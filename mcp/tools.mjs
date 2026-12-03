import {launchDashboard} from '../server/launch.mjs';
// Tool definitions shared by the stdio MCP server, the HTTP /mcp endpoint and the REST API.
import { analyzeFolder, findConfig, loadMath, verifyBooks, getBook } from '../core/loader.mjs';
import { payRanges, oddsAtLeast, distribution, pct, fmtOneIn, fmtX } from '../core/analyzer.mjs';

const dirProp = { type: 'string', description: 'Path to a Stake Engine math folder (contains index.json, lookUpTable_*.csv, books_*.jsonl.zst)' };
const modeProp = { type: 'string', description: 'Mode name from index.json, e.g. base, bonus_super' };
const unitProp = { type: 'string', enum: ['bet', 'cost'], description: 'Payout unit: multiples of the base bet (default) or of the mode cost' };

function opts(args) {
  const { config } = findConfig(args.dir);
  const overrides = {};
  if (args.cap != null) overrides.cap = Number(args.cap);
  if (args.targetRtp != null) overrides.targetRtp = Number(args.targetRtp) > 1 ? Number(args.targetRtp) / 100 : Number(args.targetRtp);
  return { config, overrides };
}

export function summarize(result) {
  return {
    status: result.status,
    targetRtp: result.targetRtp,
    cap: result.cap,
    rtpSpread: result.rtpSpread,
    flags: result.flags,
    modes: result.modes.map((m) => ({
      name: m.name, label: m.label, cost: m.cost, books: m.books, status: m.status, curve: m.curve,
      rtp: m.rtp, hitRate: m.hitRate, bustRate: m.bustRate, stakeBack: m.stakeBack, netWin: m.netWin,
      stdX: m.stdX, volatility: m.volatility, medianWinX: m.medianWinX,
      maxWinBet: m.maxWinBet, maxWinOneIn: m.maxWinOneIn, topHeavy: m.topHeavy,
      rtpBySize: m.rtpBySize, flags: m.flags,
    })),
  };
}

export const TOOLS = [
  {name:'launch_dashboard',description:'Start or reuse the local math analyzer dashboard for a math folder. Returns its browser URL.',inputSchema:{type:'object',properties:{dir:dirProp},required:['dir']},handler:a=>launchDashboard(a.dir)},
  {
    name: 'analyze_math',
    description: 'Exact analysis of every mode of a Stake Engine math folder: RTP, hit rate, bust rate, volatility, max win odds, cap check, realistic-curve check and pass/caution/fail flags.',
    inputSchema: { type: 'object', properties: { dir: dirProp, cap: { type: 'number', description: 'Max win cap in x bet (overrides config)' }, targetRtp: { type: 'number', description: 'Target RTP, e.g. 96.5 (overrides config)' } }, required: ['dir'] },
    handler: (a) => summarize(analyzeFolder(a.dir, opts(a))),
  },
  {
    name: 'pay_ranges',
    description: 'Pay-range table for one mode: probability, 1 in N and share of RTP for each payout bucket.',
    inputSchema: { type: 'object', properties: { dir: dirProp, mode: modeProp, unit: unitProp }, required: ['dir', 'mode'] },
    handler: (a) => {
      const m = modeOf(a);
      const div = a.unit === 'cost' ? 100 * m.cost : 100;
      return { mode: m.name, unit: a.unit || 'bet', ranges: payRanges(distribution(m.rows), div).map(clean) };
    },
  },
  {
    name: 'payout_odds',
    description: 'Odds of winning at least a given payout in one mode (1 in N, probability, share of RTP).',
    inputSchema: { type: 'object', properties: { dir: dirProp, mode: modeProp, payout: { type: 'number', description: 'Payout multiple, e.g. 1000' }, unit: unitProp }, required: ['dir', 'mode', 'payout'] },
    handler: (a) => {
      const m = modeOf(a);
      const div = a.unit === 'cost' ? 100 * m.cost : 100;
      const r = oddsAtLeast(distribution(m.rows), Number(a.payout), div);
      return { mode: m.name, unit: a.unit || 'bet', ...clean(r), text: `${fmtX(r.x)} or better: 1 in ${fmtOneIn(r.oneIn)} (${pct(r.prob)})` };
    },
  },
  {
    name: 'verify_books',
    description: 'Verify that every lookup-table row has a matching book whose payoutMultiplier and finalWin agree, and flag unreferenced or empty books.',
    inputSchema: { type: 'object', properties: { dir: dirProp, mode: { ...modeProp, description: 'Optional: one mode only' } }, required: ['dir'] },
    handler: (a) => verifyBooks(a.dir, a.mode, findConfig(a.dir).config),
  },
  {
    name: 'get_book',
    description: 'Return one book (simulated round) by id, with its weight and payout.',
    inputSchema: { type: 'object', properties: { dir: dirProp, mode: modeProp, id: { type: 'number' } }, required: ['dir', 'mode', 'id'] },
    handler: (a) => getBook(a.dir, a.mode, a.id, findConfig(a.dir).config),
  },
];

function modeOf(a) {
  const math = loadMath(a.dir, findConfig(a.dir).config);
  const m = math.modes.find((x) => x.name === a.mode);
  if (!m) throw new Error(`Unknown mode "${a.mode}". Modes: ${math.modes.map((x) => x.name).join(', ')}`);
  return m;
}

function clean(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) out[k] = v === Infinity ? null : v;
  return out;
}

export async function callTool(name, args = {}) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new Error(`Unknown tool ${name}`);
  return t.handler(args);
}

// Minimal MCP JSON-RPC handler (protocol 2025-06-18 subset: initialize, tools/list, tools/call, ping).
export async function handleRpc(msg) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  if (method === 'initialize') {
    return reply({
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'stake-math-analyzer', version: '1.0.0' },
      instructions: 'Analyze Stake Engine math folders. Pass the absolute path of the folder holding index.json as "dir".',
    });
  }
  if (method === 'notifications/initialized' || method?.startsWith('notifications/')) return null;
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (method === 'tools/call') {
    try {
      const data = await callTool(params?.name, params?.arguments || {});
      return reply({ content: [{ type: 'text', text: JSON.stringify(data, (k, v) => (v === Infinity ? null : v), 2) }], structuredContent: Array.isArray(data) ? { results: data } : data });
    } catch (e) {
      return reply({ content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
    }
  }
  if (id === undefined) return null;
  return error(-32601, `Method not found: ${method}`);
}
