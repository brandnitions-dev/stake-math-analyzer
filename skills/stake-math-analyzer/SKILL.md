---
name: stake-math-analyzer
description: Launch the local Stake Engine math analyzer dashboard and audit exported math using exact LUT ticket counts, RTP, payout odds, cap, payout buckets and book integrity. Use for math analysis, payout odds questions or opening the analyzer app.
---

# Stake Math Analyzer

Use the installed `stake-math-analyzer` MCP tools. Pass the absolute math folder containing `index.json`.

1. Resolve the requested game folder. Look for `stake-engine-upload/math`, `library/publish_files`, or a supplied path; do not silently analyze another game.
2. For the app, call `launch_dashboard` with `dir`. Open its returned URL using the host's browser panel. The launcher reuses a healthy dashboard for that folder, otherwise starts a loopback server on a free port.
3. Call `analyze_math`, then `payout_odds` for requested thresholds, `pay_ranges` for distribution shape, and `verify_books` for exported-book integrity.
4. Report actual odds and failures. Dashboard heuristics are diagnostic, not proof of approved distribution targets or platform acceptance. Do not change math weights or target configuration unless requested.

If MCP tools are unavailable, run the bundled helper:
`node <this-skill-directory>/scripts/run.mjs dashboard <absolute-math-folder>`
Other helper commands: `report`, `json`, `check` (nonzero on failures), `verify`.

Payout integers are hundredths of base play. RTP divides expected payout by mode cost. State whether thresholds use base-play or mode-cost multiples. Sum weights as integers; displayed decimal odds are rounded representations of those exact counts. Verify the configured cap against the requested cap and actual LUT maximum; do not assume a fixed game or a 50,000x cap.

A local installation does not deploy a cloud ChatGPT service. Local desktop/Codex, Cursor and Antigravity can execute the bundled tools; cloud-only sessions require a separately deployed and authenticated server.
