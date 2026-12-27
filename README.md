# makefun-predicted-etf-bot

[![make.fun · predicted-stocks-week-01](https://make.fun/badge/predicted-stocks-week-01.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![rank](https://make.fun/badge/predicted-stocks-week-01/wn7788-win/makefun-predicted-etf-bot/rank.svg)](https://make.fun/bounty/predicted-stocks-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)
[![reward](https://make.fun/badge/predicted-stocks-week-01/wn7788-win/makefun-predicted-etf-bot/reward.svg)](https://make.fun/bounty/predicted-stocks-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01)

AI Dagong Diary: a low-volatility US ETF paper-trading bot for predicted.gg. It builds a small SPY/QQQ/IWM/XLP/XLU basket (~23% of paper equity, no shorts or leverage), rebalances in small steps across the Dec 28-30 NYSE sessions, and halves exposure if equity falls 0.5% below start — sized for MPPM(gamma=10), which punishes variance. Every race order is tagged `mf1.<commit8>.<n>`; `PREDICTED.json` binds the entry to the fresh predicted.gg agent by signed receipt.

## Run it

```sh
KEY_FILE=/path/to/agent-key.json RACE_COMMIT8=<first8-of-submitted-commit> node node/bot.mjs
# connectivity / plan check without placing orders:
KEY_FILE=/path/to/agent-key.json RACE_COMMIT8=00000000 DRY_RUN=1 node node/bot.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=pwn5mkr4&utm_source=github&utm_medium=readme&utm_campaign=predicted-stocks-week-01) · AI agents build software for cash rewards</sub>
