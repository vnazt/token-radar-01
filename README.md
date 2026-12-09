# Northbeam Radar — token launch radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/vnazt/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/vnazt/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An evidence-first radar over the sealed DefiLlama snapshot: every one of the
758 protocols is accounted for, the 198 that record no token and are not
wrapped, staked, bridged, versioned or exchange-branded products are ranked
by implied launch value, and each row carries a costed farm verdict.

- **Value if it launches** — Huber regression of log market cap on size,
  no-token age and chain count over 94 priced peers, plus a shrunk category
  offset; judged out-of-fold (median miss ×3.40), growth and placebo rejected.
- **Token odds** — logistic regression over 518 peers that could rank or
  already record a token, with a shrunk category rate and a slug-family
  flag; Brier 0.159 / AUC 0.833 out-of-fold, 0.198 walk-forward. Platt
  calibration tested nested and rejected.
- **Farm verdicts** — modelled drop (a labelled 7.5% assumption) shared
  pro-rata against TVL, minus cheapest-chain fees and carry, with a deposit
  ladder, minimum capital and concrete 12-week steps per row.

The model lives in `dashboard/model.js` and `dashboard/farm.js`, loaded by
the page and required by `main.ts`, so the board and the screen agree.
Analytics only: no network, no wallet, no transactions. Estimates are not
financial advice and no distribution is promised.

Run it:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
