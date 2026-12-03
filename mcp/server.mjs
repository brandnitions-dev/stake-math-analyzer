#!/usr/bin/env node
// Stdio MCP server (newline-delimited JSON-RPC). Zero dependencies.
import readline from 'node:readline';
import { handleRpc } from './tools.mjs';

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'); return; }
  const batch = Array.isArray(msg) ? msg : [msg];
  for (const m of batch) {
    const res = await handleRpc(m);
    if (res) process.stdout.write(JSON.stringify(res) + '\n');
  }
});
rl.on('close', () => process.exit(0));
