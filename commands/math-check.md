---
description: Run the Stake Engine math pass/fail check (RTP, cap, curve, odds, books) and explain what to tune
argument-hint: [math-folder] [--strict]
allowed-tools: Bash, Read, Glob
---

Run the math checks without opening the dashboard.

1. Find the math folder (`$ARGUMENTS`, or the folder with `index.json` + `lookUpTable_*.csv` in this project).
2. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/math-dashboard.mjs" check <folder>` (add `--strict` if asked; it then exits 1 on CAUTION too).
3. Ask the MCP tool `verify_books` (or the dashboard's Verify tab) to confirm every book matches its lookup row when the books are present.
4. Report: overall verdict, a one-line table of modes (RTP, hit rate, max win odds, curve), and for each CAUTION/FAIL a concrete tuning suggestion (for example: reweight a tier, add books to a thin tier, remove a gap, lower a 1-in-trillions tier into a plausible range).
