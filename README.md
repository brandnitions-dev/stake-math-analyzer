# Stake Math Analyzer

Portable local analyzer, MCP tools and launcher skill for Codex, Cursor and Antigravity.

Requires Node 22.15+ with built-in Zstandard support (Node 24 recommended). No npm dependencies.

Run `node scripts/install-local.mjs` to merge the MCP server into Cursor and Antigravity user configuration and install `$stake-math-analyzer` globally. Existing configuration is backed up and other servers are preserved. Codex installation uses `.codex-plugin/plugin.json` through a local plugin marketplace.

The skill launches the dashboard with `launch_dashboard`, reuses the requested folder when already running, and otherwise opens a loopback-only server on a free port. Other tools: `analyze_math`, `pay_ranges`, `payout_odds`, `verify_books`, `get_book`.

`npm test` exercises analysis, stdio MCP and the actual dashboard lifecycle. Set `MATH_DIR` to additionally verify an external exported corpus. No game assets, LUTs or books are bundled.

Local installation is verified separately from the host application loading the tools. Reload Cursor/Antigravity or start a new Codex task after installation. Cloud-only ChatGPT cannot access localhost; the supplied ChatGPT adapter requires a separately deployed authenticated service and account connection. This installer does not publish a tunnel or claim a cloud connection.

## Original application documentation

# Stake Math Analyzer

A portable, zero-dependency toolkit that analyzes Stake Engine game math **exactly** from the published lookup tables and books, and shows it in a local dark dashboard.

- **Analysis tab**: overall PASS / CAUTION / FAIL, per-mode RTP, events, hit rate, volatility, max win and its odds, the pay-curve chart, tuning checks, the *Payout personality* table (max-win chance, stake back, net win, top-heavy RTP, RTP by payout size, bust, flags) and the *Odds* panel (100x / 500x / 1kx / 5kx / 10kx / max chips, custom payout to "1 in N", pay ranges with Range / Or better, in x bet or x mode cost).
- **Verify fairness tab**: checks every lookup row against its book (`payoutMultiplier`, `finalWin`, unreferenced or empty books) and lets you draw a weighted outcome to see which book a number selects.
- **Version selector**: compare several math folders (for example before and after a re-fit).
- **Tuning flags**: RTP vs target, RTP spread across modes, cap check, gaps, cliffs, rebounds (bumpy curves), absurd 1-in-N odds (billions / trillions), thin tiers backed by few books, bust-heavy and top-heavy modes.

Requires Node.js 20+ (Node 22.15+ / 23.8+ reads `.zst` books natively; older Node needs the `zstd` CLI on PATH for the Verify tab). No `npm install` needed.

```
math-analyzer-plugin/
  core/analyzer.mjs      pure analysis (shared by dashboard, CLI, API, MCP)
  core/loader.mjs        reads index.json, lookup CSVs, .zst books, config
  server/server.mjs      local HTTP server: dashboard, REST API, HTTP MCP endpoint
  dashboard/             single-page UI (index.html, app.js, style.css)
  bin/math-dashboard.mjs CLI: serve | report | check | json
  mcp/server.mjs         stdio MCP server (tools in mcp/tools.mjs)
  .claude-plugin/        Claude Code plugin + local marketplace manifest
  commands/, skills/     /math-dashboard, /math-check, stake-math-analyzer skill
  .mcp.json              registers the MCP server with the plugin
  cursor/                Cursor rule, commands and MCP config
  chatgpt/               OpenAPI action schema + custom GPT instructions
  test/                  node:test suite (includes Nuke Duke 2 known-results check)
```

## Use it from a terminal

```
node math-analyzer-plugin/bin/math-dashboard.mjs stake-engine-upload/math
```

Opens http://127.0.0.1:4777 (next free port if taken). More forms:

```
node bin/math-dashboard.mjs v2=path/to/new/math v1=path/to/old/math   # compare versions
node bin/math-dashboard.mjs report <mathDir>                           # text summary + flags
node bin/math-dashboard.mjs check  <mathDir> [--strict]                # exit 1 on FAIL (or CAUTION)
node bin/math-dashboard.mjs json   <mathDir>                           # full analysis JSON
```

Options: `--cap 50000`, `--target-rtp 96.5`, `--label crackedout=Doomsday`, `--port`, `--host`, `--no-open`, `--lock` (serve only the given folders; use before tunnelling).

### Project config

Put `math-analyzer.config.json` in the math folder or any of its 4 parent folders:

```json
{
  "targetRtp": 96.5,
  "cap": 50000,
  "labels": { "crackedout": "Doomsday" },
  "versions": { "v2 current": "stake-engine-upload/math", "v1 old": "docs/old/export" }
}
```

Optional thresholds (defaults): `rtpTolerance` 0.0005, `rtpSpread` 0.005, `absurdOneIn` 1e9, `impossibleOneIn` 1e11, `cliffRatio` 25, `reboundRatio` 3, `bustCaution` 0.8, `topHeavyCaution` 0.5, `thinTierProb` 0.005, `thinTierBooks` 8. Without `targetRtp` the mean of all modes is the target; without `cap` there is no cap check.

## Claude Code

The folder is both a plugin and a one-plugin marketplace.

```
/plugin marketplace add "C:/Users/Emex33/Documents/DUKE NUKEM 2/math-analyzer-plugin"
/plugin install stake-math-analyzer@stake-math-tools
```

Then, in any project:

- `/math-dashboard [mathDir]` starts the dashboard and summarizes the flags.
- `/math-check [mathDir]` runs the pass/fail check and suggests tuning steps.
- The `stake-math-analyzer` skill loads automatically for math questions.
- MCP tools: `analyze_math`, `pay_ranges`, `payout_odds`, `verify_books`, `get_book`.

To use only the MCP server without the plugin: `claude mcp add stake-math-analyzer -- node "<path>/math-analyzer-plugin/mcp/server.mjs"`.

## Cursor

1. Copy `cursor/rules/stake-math-analyzer.mdc` into the project's `.cursor/rules/`.
2. Copy `cursor/commands/*.md` into `.cursor/commands/` (they show up as `/math-dashboard` and `/math-check`). Replace `<analyzer>` with this folder's path.
3. Optional MCP: merge `cursor/mcp.json` into `.cursor/mcp.json` (or `~/.cursor/mcp.json`) and fix the path if the folder moved.

## ChatGPT

See [chatgpt/GPT_INSTRUCTIONS.md](chatgpt/GPT_INSTRUCTIONS.md): a custom GPT with an Action built from `chatgpt/openapi.yaml` (server started with `--lock` and exposed through an HTTPS tunnel), or an MCP connector to `/mcp`. The GPT instructions are in the same file.

## HTTP API (local)

| Endpoint | Purpose |
|---|---|
| `GET /api/versions` | loaded versions and config |
| `GET /api/analysis?version=` | full analysis (with lookup rows) |
| `GET /api/verify?version=&mode=` | book integrity |
| `GET /api/book?version=&mode=&id=` | one book |
| `GET /api/tools/<tool>?...` | REST mirror of the MCP tools |
| `POST /mcp` | MCP JSON-RPC over HTTP (disabled with `--lock`) |

## How the numbers are computed

- Lookup row = `id,weight,payoutMultiplier`; `payoutMultiplier` is hundredths of the base bet. Mode `cost` is in base bets.
- P(row) = weight / total weight, with BigInt sums so large weights stay exact. RTP = sum(weight x payout) / (total x 100 x cost).
- x cost = payout / cost (bucket tables, curve check, stake back, net win, top-heavy). x bet = payout in base bets (cap, max win, odds chips by default).
- Stake back = P(payout >= cost). Net win = P(payout > cost). Top-heavy = share of RTP from wins >= 100x cost. Volatility = standard deviation of the return in x cost (Low < 10, Medium < 30, High < 80, Very high above).
- Curve check (x cost tiers, winning tiers only): `gap` = empty tier between populated ones; `rebound` = a tier more than 3x likelier than the dip below it; `cliff` = odds fall more than 25x between neighbours; `absurd-odds` = reachable tier rarer than 1 in a billion (FAIL at 1 in 100 billion); `thin-tier` = a tier with >= 0.5% of rounds backed by fewer than 8 books.

## Tests

```
node --test test/analyzer.test.mjs
```

Set `MATH_DIR` to run the known-results test against another folder; by default it uses `../stake-engine-upload/math` (Nuke Duke 2: every mode 96.50% RTP, 50,000x max win, Doomsday 85% zero-pay and flagged bumpy).
