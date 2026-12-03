# Math check

Run `node <analyzer>/bin/math-dashboard.mjs check <mathDir>` for the Stake Engine math folder in this project (the folder with `index.json` and `lookUpTable_*.csv`). Report the overall verdict, one line per mode (RTP, hit rate, max-win odds, curve) and a concrete tuning step for every CAUTION or FAIL.

Replace `<analyzer>` with the path of the math-analyzer-plugin folder.
