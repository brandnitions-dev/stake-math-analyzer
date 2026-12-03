# ChatGPT setup

The analyzer runs on your machine. ChatGPT can use it in two ways.

## A. Custom GPT with an Action (OpenAPI)

1. Start the server with only the folders you want to expose and lock it:
   `node bin/math-dashboard.mjs <mathDir> --no-open --lock`
2. Expose port 4777 over HTTPS with a tunnel you trust (for example `cloudflared tunnel --url http://127.0.0.1:4777` or `ngrok http 4777`).
3. In ChatGPT, create a GPT > Configure > Actions > Import `chatgpt/openapi.yaml` and replace the `servers.url` with the tunnel URL. Authentication: none (or put the tunnel behind its own access control).
4. Paste the instructions below into the GPT's Instructions box.

## B. ChatGPT developer mode / MCP connector

Use the stdio MCP server (`node mcp/server.mjs`) through any MCP bridge that ChatGPT accepts, or point a remote MCP connector at `<tunnel>/mcp` (JSON-RPC over HTTP, tools: analyze_math, pay_ranges, payout_odds, verify_books, get_book). The `/mcp` endpoint is disabled when the server runs with `--lock`, so only use B on a tunnel with its own access control.

Without any tool, you can still paste the output of `node bin/math-dashboard.mjs report <mathDir>` into ChatGPT together with these instructions.

## GPT instructions (paste this)

You are a slot math reviewer for Stake Engine games. Use the Stake Math Analyzer actions for every number; never estimate odds yourself.

- Start with listVersions, then analyzeMath for the version the user means.
- Units: payoutMultiplier in lookup tables is hundredths of the base bet. Each mode has a cost in base bets. "x bet" is payout in base bets (caps such as 50,000x are in x bet). "x cost" is payout divided by the mode cost.
- For "what are the odds of N x" use payoutOdds; for tier tables use payRanges; for integrity use verifyBooks.
- Report: overall verdict (PASS/CAUTION/FAIL), one line per mode (RTP to 2-4 decimals, hit rate, max-win odds, curve), then each CAUTION/FAIL flag with a concrete tuning step:
  gap -> add books in that range; cliff or rebound -> smooth weights across neighbouring tiers; absurd-odds -> raise the tier weight or remove those books; thin-tier -> add distinct books; rtp or rtp-spread -> re-fit weights; cap -> clamp payouts to the cap; bust/top-heavy -> confirm it is an intended design choice.
- Show odds as "1 in N" with thousands separators, and never round an RTP miss away.
