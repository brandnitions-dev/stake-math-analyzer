---
description: Launch the Stake Engine math dashboard on a math folder and open it in the browser
argument-hint: [math-folder ...] [--port 4777] [--cap 50000] [--target-rtp 96.5]
allowed-tools: Bash, Read, Glob
---

Launch the local math analysis dashboard for a Stake Engine math folder.

1. Work out the math folder. Use `$ARGUMENTS` if given. Otherwise look in the current project for a folder that contains `index.json` next to `lookUpTable_*.csv` files (common places: `stake-engine-upload/math`, `math/publish_files`, `library/publish_files`). If several exist, pick the one the upload uses and mention the others.
2. Start the server in the background (it keeps running) with:
   `node "${CLAUDE_PLUGIN_ROOT}/bin/math-dashboard.mjs" <folder> [extra flags from $ARGUMENTS]`
   Several folders can be passed to compare versions (`name=path` sets a version name). It binds to 127.0.0.1, picks the next free port if 4777 is taken, and opens the default browser.
3. Read the server's first output line to get the URL and give it to the user.
4. Also run `node "${CLAUDE_PLUGIN_ROOT}/bin/math-dashboard.mjs" report <folder>` and summarize the overall verdict and every CAUTION/FAIL flag in a few lines, with what to tune for each.

If `math-analyzer.config.json` exists in the math folder or a parent, it sets `cap`, `targetRtp`, mode `labels` and extra `versions`; mention it if found. If none exists and the user states a cap or target RTP, pass `--cap` / `--target-rtp`.
