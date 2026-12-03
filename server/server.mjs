// Local dashboard + REST API + HTTP MCP endpoint. Zero dependencies. Binds to 127.0.0.1 by default.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeFolder, findConfig, resolveVersions, resolveMathDir, verifyBooks, getBook } from '../core/loader.mjs';
import { callTool, handleRpc } from '../mcp/tools.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = {
  '/': ['dashboard/index.html', 'text/html; charset=utf-8'],
  '/index.html': ['dashboard/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['dashboard/app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['dashboard/style.css', 'text/css; charset=utf-8'],
  '/core/analyzer.mjs': ['core/analyzer.mjs', 'text/javascript; charset=utf-8'],
  '/openapi.yaml': ['chatgpt/openapi.yaml', 'text/yaml; charset=utf-8'],
};

export function createServer({ dirs = [], overrides = {}, configOverride, configFile, lock = false } = {}) {
  const first = dirs[0] ? (dirs[0].includes('=') && !/^[a-zA-Z]:\\/.test(dirs[0]) ? dirs[0].split(/=(.*)/s)[1] : dirs[0]) : process.cwd();
  const found = configOverride ? { file: configFile ?? null, config: configOverride } : findConfig(resolveMathDir(first));
  const config = found.config;
  let versions = resolveVersions(dirs, config, found.file);
  const cache = new Map();

  const versionDir = (name) => {
    const v = versions.find((x) => x.name === name) || versions[0];
    if (!v) throw httpError(404, 'No math folder loaded');
    return v;
  };
  const analysis = (v) => {
    const idx = path.join(v.dir, 'index.json');
    const stamp = fs.readdirSync(v.dir).map((f) => fs.statSync(path.join(v.dir, f)).mtimeMs).join(',') + JSON.stringify(overrides);
    const hit = cache.get(v.dir);
    if (hit && hit.stamp === stamp) return hit.result;
    if (!fs.existsSync(idx)) throw httpError(404, `index.json missing in ${v.dir}`);
    const result = { version: v.name, ...analyzeFolder(v.dir, { config, overrides }) };
    cache.set(v.dir, { stamp, result });
    return result;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
        return res.end(fs.readFileSync(path.join(ROOT, file)));
      }
      if (url.pathname === '/mcp') {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST JSON-RPC to /mcp' });
        if (lock) throw httpError(403, 'HTTP MCP is disabled with --lock; use the REST tools under /api/tools');
        const body = JSON.parse((await readBody(req)) || 'null');
        const batch = Array.isArray(body) ? body : [body];
        const out = (await Promise.all(batch.map(handleRpc))).filter(Boolean);
        if (!out.length) { res.writeHead(202); return res.end(); }
        return send(res, 200, Array.isArray(body) ? out : out[0]);
      }
      if (url.pathname === '/api/versions') {
        if (req.method === 'POST') {
          if (lock) throw httpError(403, 'Server started with --lock: loading other folders is disabled');
          const body = JSON.parse((await readBody(req)) || '{}');
          const dir = resolveMathDir(String(body.dir || ''));
          const name = String(body.name || path.basename(path.dirname(dir)) + '/' + path.basename(dir));
          versions = [...versions.filter((v) => v.dir !== dir && v.name !== name), { name, dir }];
          return send(res, 200, { versions: publicVersions(), added: name });
        }
        return send(res, 200, { versions: publicVersions(), config: { labels: config.labels || {}, cap: config.cap ?? null, targetRtp: config.targetRtp ?? null, file: found.file } });
      }
      const q = Object.fromEntries(url.searchParams);
      if (url.pathname === '/api/analysis') return send(res, 200, analysis(versionDir(q.version)));
      if (url.pathname === '/api/verify') return send(res, 200, { version: versionDir(q.version).name, results: verifyBooks(versionDir(q.version).dir, q.mode || undefined, config) });
      if (url.pathname === '/api/book') return send(res, 200, getBook(versionDir(q.version).dir, q.mode, q.id, config));
      // REST mirror of the MCP tools (used by the ChatGPT OpenAPI action)
      const tool = url.pathname.match(/^\/api\/tools\/([a-z_]+)$/);
      if (tool) {
        const args = req.method === 'POST' ? JSON.parse((await readBody(req)) || '{}') : { ...q };
        if (lock || !args.dir) args.dir = versionDir(args.version).dir; // --lock: only the loaded versions are reachable
        for (const k of ['cap', 'targetRtp', 'payout', 'id']) if (args[k] != null) args[k] = Number(args[k]);
        return send(res, 200, await callTool(tool[1], args));
      }
      send(res, 404, { error: 'Not found' });
    } catch (e) {
      send(res, e.status || 400, { error: e.message });
    }
  });

  function publicVersions() { return versions.map((v) => ({ name: v.name, dir: v.dir })); }
  return server;
}

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function send(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data, (k, v) => (v === Infinity ? null : typeof v === 'bigint' ? v.toString() : v)));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = ''; req.on('data', (c) => { s += c; if (s.length > 1e6) reject(new Error('Body too large')); });
    req.on('end', () => resolve(s)); req.on('error', reject);
  });
}

export function listen(server, port, host = '127.0.0.1', tries = 10) {
  return new Promise((resolve, reject) => {
    const attempt = (p, left) => {
      server.once('error', (e) => { if (e.code === 'EADDRINUSE' && left > 0) attempt(p + 1, left - 1); else reject(e); });
      server.listen(p, host, () => resolve(server.address().port));
    };
    attempt(port, tries);
  });
}
