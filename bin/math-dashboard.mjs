#!/usr/bin/env node
// math-dashboard CLI
//   math-dashboard [serve] <mathDir|name=dir ...> [--port 4777] [--host 127.0.0.1] [--no-open]
//   math-dashboard report <mathDir>        text summary with flags
//   math-dashboard check  <mathDir> [--strict]   exit 1 on fail (or on caution with --strict)
//   math-dashboard json   <mathDir>        full JSON analysis
// Common: --cap 50000  --target-rtp 96.5  --label crackedout=Doomsday
import { spawn } from 'node:child_process';
import { analyzeFolder, findConfig, resolveMathDir } from '../core/loader.mjs';
import { pct, fmtOneIn, fmtX } from '../core/analyzer.mjs';
import { createServer, listen } from '../server/server.mjs';

const argv = process.argv.slice(2);
const cmds = ['serve', 'report', 'check', 'json', 'help'];
const cmd = cmds.includes(argv[0]) ? argv.shift() : 'serve';
const flags = {}; const dirs = []; const labels = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    const boolFlags = ['no-open', 'strict', 'help', 'lock'];
    const v = boolFlags.includes(k) ? true : inline ?? argv[++i];
    if (k === 'label') { const [m, l] = String(v).split(/=(.*)/s); labels[m] = l; } else flags[k] = v;
  } else dirs.push(a);
}

if (cmd === 'help' || flags.help) {
  console.log(`math-dashboard — exact Stake Engine math analysis

  math-dashboard [serve] <mathDir|name=dir ...> [--port 4777] [--host 127.0.0.1] [--no-open] [--lock]
  math-dashboard report  <mathDir>
  math-dashboard check   <mathDir> [--strict]
  math-dashboard json    <mathDir>

Options: --cap <x bet>  --target-rtp <96.5>  --label <mode>=<name>
--lock serves only the folders given at start (use it before exposing the port through a tunnel).
A math-analyzer.config.json in the math folder or up to 4 parents sets cap, targetRtp,
labels and extra versions.`);
  process.exit(0);
}
if (!dirs.length) dirs.push(process.cwd());

const overrides = {};
if (flags.cap != null) overrides.cap = Number(flags.cap);
if (flags['target-rtp'] != null) { const t = Number(flags['target-rtp']); overrides.targetRtp = t > 1 ? t / 100 : t; }

function loadConfig(dir) {
  const plain = dir.includes('=') && !/^[a-zA-Z]:\\/.test(dir) ? dir.split(/=(.*)/s)[1] : dir;
  const { config, file } = findConfig(resolveMathDir(plain));
  return { config: { ...config, labels: { ...(config.labels || {}), ...labels } }, file, plain };
}

if (cmd === 'serve') {
  const { config, file } = loadConfig(dirs[0]);
  const srv = createServer({ dirs, overrides, configOverride: config, configFile: file, lock: !!flags.lock });
  const port = await listen(srv, Number(flags.port || process.env.MATH_DASHBOARD_PORT || 4777), flags.host || '127.0.0.1');
  const url = `http://${flags.host || '127.0.0.1'}:${port}/`;
  console.log(`Math dashboard running at ${url}`);
  console.log(`Math folder(s): ${dirs.join(', ')}`);
  console.log('Press Ctrl+C to stop.');
  if (!flags['no-open']) openBrowser(url);
} else {
  const { config, plain } = loadConfig(dirs[0]);
  const r = analyzeFolder(plain, { config, overrides });
  if (cmd === 'json') {
    process.stdout.write(JSON.stringify(r, (k, v) => (v === Infinity ? null : k === 'rows' ? undefined : v), 2) + '\n');
  } else {
    printReport(r);
    if (cmd === 'check') process.exit(r.status === 'fail' || (flags.strict && r.status === 'caution') ? 1 : 0);
  }
}

function printReport(r) {
  const tag = (s) => ({ pass: 'PASS', caution: 'CAUTION', fail: 'FAIL', info: 'info' }[s] || s);
  console.log(`\n${r.mathDir}`);
  console.log(`Overall: ${tag(r.status)}  (${r.counts.pass} pass, ${r.counts.caution} caution, ${r.counts.fail} fail)  target RTP ${pct(r.targetRtp, 2)} [${r.targetRtpSource}]  cap ${r.cap != null ? fmtX(r.cap) : 'not set'}  spread ${pct(r.rtpSpread, 4)}\n`);
  const head = ['Mode', 'Cost', 'RTP', 'Hit', 'Bust', 'Stake back', 'Std (x cost)', 'Max win', 'Max 1 in', 'Curve', 'Status'];
  const rows = r.modes.map((m) => [m.label, `${m.cost}x`, pct(m.rtp, 4), pct(m.hitRate), pct(m.bustRate), pct(m.stakeBack), `${m.stdX.toFixed(1)} ${m.volatility}`, fmtX(m.maxWinBet), fmtOneIn(m.maxWinOneIn), m.curve, tag(m.status)]);
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((x) => String(x[i]).length)));
  const line = (cells) => cells.map((c, i) => String(c).padEnd(w[i])).join('  ');
  console.log(line(head)); console.log(w.map((n) => '-'.repeat(n)).join('  '));
  rows.forEach((x) => console.log(line(x)));
  console.log('\nFlags:');
  for (const m of r.modes) for (const f of m.flags) if (f.level !== 'pass') console.log(`  [${tag(f.level)}] ${m.label}: ${f.message}`);
  for (const f of r.flags) if (!f.code.startsWith('mode:')) console.log(`  [${tag(f.level)}] ${f.message}`);
  console.log('');
}

function openBrowser(url) {
  const p = process.platform;
  const [c, a] = p === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : p === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(c, a, { stdio: 'ignore', detached: true }).unref(); } catch { /* no browser */ }
}
