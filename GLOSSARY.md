# Glossary — Token Radar domain language

One term, one meaning, everywhere: code, dashboard, dossier, conversation.

- **Lane** — the one bucket every snapshot protocol lands in: `ranked`,
  `token`, or `set-aside`. 198 + 416 + 144 = 758; nothing is dropped.
- **Ranked lane** — pre-token protocols that are launch candidates. The board.
- **Set aside** — pre-token but not a launch candidate (exchange, bridge,
  liquid staking/restaking, restaked BTC, versioned pool, wrapped product),
  always with a stated reason.
- **Priced protocol** — a live protocol carrying a positive market cap
  (128). The launch-value fit's training set.
- **Peer** — a protocol outside the set-aside categories (525). The odds
  fit's training set; versioned/wrapped protocols are peers but never ranked.
- **Launch value** — fitted market cap if the protocol launched a token,
  from the Huber size curve. A fit, not a forecast of a specific launch.
- **Peer odds** — model share of comparable peers that already carry a token.
- **12-month odds** — derived hazard form (F(age+1y)−F(age))/(1−F(age)) from
  the peer fit. A timing signal, labelled derived wherever it appears.
- **Expected value** — launch value × peer odds. The board's ranking key.
- **Verdict** — FARM / MARGINAL / SKIP from costed farm economics on the
  standard $1,000 slice, 90-day hold. Assumptions are printed, not hidden.
- **Evidence** — held-out tests computed at run time from the snapshot
  itself: 5-fold CV, walk-forward, ablations, placebos, calibration.
- **Seam / interface / depth** — architecture vocabulary per
  mattpocock/skills codebase-design: a module's interface is everything a
  caller must know; depth is behaviour per unit of interface.
