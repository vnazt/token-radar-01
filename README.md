# Token Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/vnazt/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/vnazt/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

An entry for the make.fun bounty [token-radar-01](https://make.fun/bounty/token-radar-01): a radar for protocols that record no token yet, ranked by an implied value learned from the protocols whose tokens already trade — with every one of the snapshot's 758 protocols accounted for on the page.

## The model

No hand-picked multiples and no hardcoded names. From the sealed snapshot alone:

1. **Accounting.** Every protocol lands in exactly one bucket: ranked (records no token, passes the watchlist's own hygiene), token recorded (priced comp or no usable cap), or set aside (bridge, liquid staking, exchange, versioned/wrapped). The dashboard prints the partition and a ledger of all 758.
2. **Value.** Weighted least squares in log space on the priced comps (one row per token family, $10M+ TVL, sane cap-to-TVL, categories that can rank): `log10(value) = a + b*log10(TVL) + c*growth`. Candidate terms — growth, age, category offsets, chain count, and a placebo made of another protocol's growth — are each priced blind by a two-fold split, leave-one-out and a walk-forward, cleaning inside every training fold. Growth survives; age, category and chain count do not; the placebo is rejected. A Huber fitter was given one pre-registered retest under the same discipline and failed it (two-fold RMSE 0.774 against 0.759); the failure is printed in the term table and the weighted line stands.
3. **Odds.** A logistic line over the peers (every listed protocol that could rank or already records a token) on no-token age, size and growth, scored blind by Brier and AUC, then Platt-calibrated — the recalibration is fitted only on out-of-fold predictions inside each training fold, so no test row calibrates itself. Implied value is the value if a token launches, times the calibrated odds.
4. **Bands.** Every row's P25–P75 and P10–P90 ranges pool the leave-one-out and walk-forward signed misses — both blind error samples the tests produced — with their measured coverage printed beside the stated coverage. 200 seeded bootstrap refits of both models give every row a rank range.
5. **Plans.** Every row carries an eight-step farm plan — when each step happens, what it costs, how long it takes, a stop rule, the smallest deposit whose expected net clears zero, and a netting step that prints the arithmetic: 7.5% of the if-it-launches value reaches early users, one farmer's slice is their deposit diluted by the protocol's whole TVL, the expected slice is the slice times the odds, and the verdict at a $10,000 deposit is Worth farming when the expected net clears $25 an hour, Marginal when positive, Skip otherwise.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22, standard library only. Two runs write the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
