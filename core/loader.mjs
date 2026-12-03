// Node-side loading of a Stake Engine math folder (index.json + lookup tables + books)
// and discovery of an optional math-analyzer.config.json.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { parseLookupCsv, analyzeGame, titleize } from './analyzer.mjs';

export const CONFIG_NAME = 'math-analyzer.config.json';

// Look for math-analyzer.config.json in the math folder and up to 4 parents.
export function findConfig(startDir) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 5; i++) {
    const f = path.join(dir, CONFIG_NAME);
    if (fs.existsSync(f)) return { file: f, config: JSON.parse(fs.readFileSync(f, 'utf8')) };
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return { file: null, config: {} };
}

// Accepts a folder containing index.json, or a folder with a single subfolder that does
// (e.g. stake-engine-upload -> stake-engine-upload/math).
export function resolveMathDir(dir) {
  const abs = path.resolve(dir);
  if (fs.existsSync(path.join(abs, 'index.json'))) return abs;
  for (const sub of ['math', 'publish_files', 'library/publish_files', 'export']) {
    const p = path.join(abs, sub);
    if (fs.existsSync(path.join(p, 'index.json'))) return p;
  }
  throw new Error(`No index.json found in ${abs} (expected a Stake Engine math folder)`);
}

export function loadIndex(mathDir) {
  const index = JSON.parse(fs.readFileSync(path.join(mathDir, 'index.json'), 'utf8'));
  if (!Array.isArray(index.modes) || !index.modes.length) throw new Error('index.json has no modes');
  return index;
}

export function loadMath(dir, config = {}) {
  const mathDir = resolveMathDir(dir);
  const index = loadIndex(mathDir);
  const labels = config.labels || {};
  const modes = index.modes.map((m) => {
    const file = path.join(mathDir, m.weights);
    if (!fs.existsSync(file)) throw new Error(`Missing lookup table ${m.weights} for mode ${m.name}`);
    return {
      name: m.name,
      label: labels[m.name] || titleize(m.name),
      cost: m.cost,
      events: m.events,
      weights: m.weights,
      rows: parseLookupCsv(fs.readFileSync(file, 'utf8')),
    };
  });
  return { mathDir, index, modes };
}

export function optionsFromConfig(config = {}, overrides = {}) {
  const o = {};
  if (config.targetRtp != null) o.targetRtp = config.targetRtp > 1 ? config.targetRtp / 100 : config.targetRtp;
  if (config.cap != null) o.cap = Number(config.cap);
  for (const k of ['rtpTolerance', 'rtpSpread', 'absurdOneIn', 'impossibleOneIn', 'cliffRatio', 'reboundRatio', 'bustCaution', 'topHeavyCaution', 'thinTierProb', 'thinTierBooks']) {
    if (config[k] != null) o[k] = Number(config[k]);
  }
  for (const [k, v] of Object.entries(overrides)) if (v != null) o[k] = v;
  return o;
}

export function analyzeFolder(dir, { config, overrides } = {}) {
  const cfg = config ?? findConfig(dir).config;
  const math = loadMath(dir, cfg);
  const result = analyzeGame(math.modes, optionsFromConfig(cfg, overrides));
  result.mathDir = math.mathDir;
  return result;
}

// ---------- books ----------

export function decompress(file) {
  const buf = fs.readFileSync(file);
  if (!file.endsWith('.zst')) return buf.toString('utf8');
  if (typeof zlib.zstdDecompressSync === 'function') return zlib.zstdDecompressSync(buf).toString('utf8');
  const r = spawnSync('zstd', ['-dc', file], { maxBuffer: 1 << 30 });
  if (r.status === 0) return r.stdout.toString('utf8');
  throw new Error('Cannot read .zst books: needs Node 22.15+/23.8+ (zlib zstd) or the zstd CLI on PATH');
}

const bookCache = new Map();
export function loadBooks(mathDir, mode) {
  const file = path.join(mathDir, mode.events);
  const key = `${file}:${fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0}`;
  if (bookCache.has(key)) return bookCache.get(key);
  if (!fs.existsSync(file)) throw new Error(`Missing books file ${mode.events}`);
  const map = new Map();
  for (const line of decompress(file).split('\n')) {
    if (!line.trim()) continue;
    const b = JSON.parse(line);
    map.set(b.id, b);
  }
  bookCache.set(key, map);
  return map;
}

// Check that every lookup row has a matching book with the same payout, and vice versa.
export function verifyBooks(dir, modeName, config = {}) {
  const math = loadMath(dir, config);
  const targets = modeName ? math.modes.filter((m) => m.name === modeName) : math.modes;
  if (!targets.length) throw new Error(`Unknown mode ${modeName}`);
  return targets.map((mode) => {
    const t0 = Date.now();
    const issues = [];
    let books;
    try { books = loadBooks(math.mathDir, mode); } catch (e) { return { mode: mode.name, label: mode.label, status: 'fail', issues: [e.message] }; }
    let mismatched = 0, missing = 0, finalMismatch = 0, emptyEvents = 0;
    const ids = new Set();
    for (const r of mode.rows) {
      if (ids.has(r.id)) issues.push(`Duplicate lookup id ${r.id}`);
      ids.add(r.id);
      const b = books.get(r.id);
      if (!b) { missing++; if (missing <= 5) issues.push(`Lookup id ${r.id} has no book`); continue; }
      if (Number(b.payoutMultiplier) !== r.payout) { mismatched++; if (mismatched <= 5) issues.push(`Book ${r.id}: payoutMultiplier ${b.payoutMultiplier} != lookup ${r.payout}`); }
      const ev = Array.isArray(b.events) ? b.events : [];
      if (!ev.length) emptyEvents++;
      const fin = [...ev].reverse().find((e) => e && e.type === 'finalWin');
      if (fin && fin.amount != null && Number(fin.amount) !== r.payout) { finalMismatch++; if (finalMismatch <= 5) issues.push(`Book ${r.id}: finalWin ${fin.amount} != payout ${r.payout}`); }
    }
    const extra = [...books.keys()].filter((id) => !ids.has(id)).length;
    if (extra) issues.push(`${extra} book(s) not referenced by the lookup table`);
    if (emptyEvents) issues.push(`${emptyEvents} book(s) have no events`);
    const zeroWeight = mode.rows.filter((r) => r.weight === 0).length;
    const status = missing || mismatched || finalMismatch ? 'fail' : extra || emptyEvents ? 'caution' : 'pass';
    return {
      mode: mode.name, label: mode.label, status,
      lookupRows: mode.rows.length, books: books.size,
      missing, mismatched, finalMismatch, extra, emptyEvents, zeroWeight,
      ms: Date.now() - t0, issues,
    };
  });
}

export function getBook(dir, modeName, id, config = {}) {
  const math = loadMath(dir, config);
  const mode = math.modes.find((m) => m.name === modeName);
  if (!mode) throw new Error(`Unknown mode ${modeName}`);
  const b = loadBooks(math.mathDir, mode).get(Number(id));
  if (!b) throw new Error(`No book ${id} in ${modeName}`);
  const row = mode.rows.find((r) => r.id === Number(id));
  return { mode: modeName, id: Number(id), weight: row?.weight ?? null, payout: b.payoutMultiplier, payoutX: b.payoutMultiplier / 100, book: b };
}

// ---------- versions ----------

// versions from config ({"versions": {"v4": "path"}}), CLI dirs, or the single folder.
export function resolveVersions(dirs, config, configFile) {
  const out = [];
  const base = configFile ? path.dirname(configFile) : process.cwd();
  if (config.versions && typeof config.versions === 'object') {
    for (const [name, p] of Object.entries(config.versions)) {
      try { out.push({ name, dir: resolveMathDir(path.resolve(base, p)) }); } catch { /* skip missing */ }
    }
  }
  for (const d of dirs) {
    const [name, p] = d.includes('=') && !/^[a-zA-Z]:\\/.test(d) ? d.split(/=(.*)/s) : [null, d];
    const dir = resolveMathDir(p);
    if (out.some((v) => v.dir === dir)) continue;
    out.unshift({ name: name || path.basename(path.dirname(dir)) + '/' + path.basename(dir), dir });
  }
  return out;
}
