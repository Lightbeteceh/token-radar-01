# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Lightbeteceh/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Lightbeteceh/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: all 758 protocols in the sealed DefiLlama snapshot (2026-11-14) accounted for in three lanes — 198 ranked, 416 already carrying a token, 144 set aside with reasons — and the 198 rankable pre-token protocols ordered by expected value = fitted launch value (Huber size curve on 128 priced live protocols, held-out median miss ×3.27 CV / ×2.89 walk-forward vs the starter's ×4.91) × peer token odds (ridge logistic over 442 peers, AUC 0.763 CV / 0.703 walk-forward). Every row carries bootstrap rank ranges and a costed farm verdict (pro-rata $1,000 slice, 90-day hold, gas and carry deducted): 45 FARM, 65 MARGINAL, 88 SKIP. No protocol name is special-cased; both models are fitted and held-out tested at run time from the snapshot itself. Top pick: Polymarket International, expected value $194.2M (launch $293.4M × 66% peer odds).

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22, standard library only. The program reads the sealed snapshot, writes the ranked board to `out/board.json`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json` for the judge.

---

<sub>Entered on [make.fun](https://make.fun/?ref=epgnnttm&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
