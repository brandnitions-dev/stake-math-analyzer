// node --test test/
// Unit tests run anywhere. The "Duke 2" block runs only when MATH_DIR (or the default
// Nuke Duke 2 path next to this plugin) exists, and checks the known published results.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLookupCsv, analyzeMode, analyzeGame, payRanges, distribution, oddsAtLeast, curveCheck, fmtOneIn } from '../core/analyzer.mjs';
import { analyzeFolder, verifyBooks } from '../core/loader.mjs';
import { handleRpc } from '../mcp/tools.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

test('parses lookup CSV and computes exact RTP / hit rate', () => {
  // 3 outcomes: 50% pay 0, 40% pay 1x, 10% pay 5.5x  -> RTP = 0.4 + 0.55 = 0.95
  const rows = parseLookupCsv('1,5,0\n2,4,100\n3,1,550\n');
  const m = analyzeMode({ name: 'base', cost: 1 }, rows);
  assert.equal(m.books, 3);
  assert.ok(Math.abs(m.rtp - 0.95) < 1e-12);
  assert.ok(Math.abs(m.hitRate - 0.5) < 1e-12);
  assert.ok(Math.abs(m.stakeBack - 0.5) < 1e-12);
  assert.ok(Math.abs(m.netWin - 0.1) < 1e-12);
  assert.equal(m.maxWinBet, 5.5);
  assert.ok(Math.abs(m.maxWinOneIn - 10) < 1e-9);
});

test('mode cost scales RTP and cost-unit buckets', () => {
  const rows = parseLookupCsv('1,1,0\n2,1,19000\n'); // half the time 190x bet on a 100x buy
  const m = analyzeMode({ name: 'bonus', cost: 100 }, rows);
  assert.ok(Math.abs(m.rtp - 0.95) < 1e-12);
  const r = payRanges(distribution(rows), 100 * 100).find((b) => b.label === '1-2x');
  assert.ok(Math.abs(r.prob - 0.5) < 1e-12);
  assert.ok(Math.abs(oddsAtLeast(distribution(rows), 190, 100).oneIn - 2) < 1e-9);
});

test('huge weights stay exact (bigint sums)', () => {
  const rows = parseLookupCsv('1,263975155280000,0\n2,1,5000000\n');
  const m = analyzeMode({ name: 'x', cost: 1 }, rows);
  assert.equal(m.totalWeight, '263975155280001');
  assert.ok(m.maxWinOneIn > 2.6e14);
});

test('curve check flags rebound, cliff, gap and absurd odds', () => {
  const t = (label, prob) => ({ label, prob, oneIn: prob ? 1 / prob : Infinity, books: 50 });
  const zero = t('0x', 0.5);
  assert.equal(curveCheck([zero, t('a', 0.2), t('b', 0.1), t('c', 0.05), t('d', 0.02)]).verdict, 'smooth');
  assert.equal(curveCheck([zero, t('a', 0.2), t('b', 0.01), t('c', 0.1)]).verdict, 'bumpy');      // rebound
  assert.equal(curveCheck([zero, t('a', 0.2), t('b', 0.001)]).verdict, 'bumpy');                 // cliff
  assert.equal(curveCheck([zero, t('a', 0.2), t('b', 0), t('c', 0.05)]).verdict, 'bumpy');       // gap
  const absurd = curveCheck([zero, t('a', 0.2), t('b', 1e-13)], { ...curveCheck.defaults, absurdOneIn: 1e9, impossibleOneIn: 1e11, cliffRatio: 1e20, reboundRatio: 3, thinTierProb: 1, thinTierBooks: 0 });
  assert.ok(absurd.flags.some((f) => f.code === 'absurd-odds' && f.level === 'fail'));
});

test('game RTP spread fails when modes disagree', () => {
  const a = { name: 'a', cost: 1, rows: parseLookupCsv('1,1,0\n2,1,193\n') }; // 96.5%
  const b = { name: 'b', cost: 1, rows: parseLookupCsv('1,1,0\n2,1,180\n') }; // 90%
  const g = analyzeGame([a, b], { cap: 50000 });
  assert.equal(g.status, 'fail');
  assert.ok(g.flags.some((f) => f.code === 'rtp-spread' && f.level === 'fail'));
});

test('fmtOneIn formats large numbers', () => {
  assert.equal(fmtOneIn(68219199), '68.22 million');
  assert.equal(fmtOneIn(1.0e12), '1.00 trillion');
  assert.equal(fmtOneIn(Infinity), 'never');
});

test('MCP handler lists tools', async () => {
  const r = await handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(r.result.tools.map((t) => t.name).sort(), ['analyze_math', 'get_book', 'launch_dashboard', 'pay_ranges', 'payout_odds', 'verify_books']);
});

const MATH = process.env.MATH_DIR;
test('explicit exported math integration', { skip: !MATH && 'Set MATH_DIR to audit an external export' }, () => {
  const r = analyzeFolder(MATH);
  assert.ok(r.modes.length);
  for (const m of r.modes) assert.ok(Number.isFinite(m.rtp) && m.maxWinBet >= 0);
  for (const result of verifyBooks(MATH)) assert.equal(result.status, 'pass');
});
