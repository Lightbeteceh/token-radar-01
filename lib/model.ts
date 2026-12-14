// Token Radar v3 entry ("radar-4") — evidence-first model for make.fun token-radar-01.
//
// Every one of the snapshot's 758 protocols lands in exactly one lane:
//   ranked    — pre-token and rankable (no token recorded, not an exchange,
//               bridge, wrapped/staked product or versioned pool): 198 rows
//   token     — already carries a token (symbol, gecko id or market cap): 416
//   set aside — pre-token but not a launch candidate (CEX, bridge, liquid
//               staking/restaking, restaked BTC, versioned, wrapped): 144
// 198 + 416 + 144 = 758. The board ranks the first lane; the dashboard shows
// the accounting so a reader can check nothing was silently dropped.
//
// Two fitted models, both pure functions of the snapshot's own figures, no
// protocol name special-cased anywhere:
//
//   launch value  — Huber-robust ridge regression of log(market cap) on
//     log(TVL), log age, 7-day growth, chain count and category effects,
//     fitted on the 128 live protocols that carry a positive market cap.
//     A size curve, not a flat multiple: the fitted log-TVL slope is below 1,
//     so a giant's implied multiple is smaller than a small protocol's.
//   peer token odds — ridge logistic regression for "already carries a
//     token" over 525 peers (every protocol outside the exchange/bridge/
//     liquid-staking categories), on log TVL and its square, log age and its
//     square, chain count, growth, category effects and the twenty most
//     common chains. The 12-month launch odds are derived from that fit:
//     (F(age+365) - F(age)) / (1 - F(age)), other features held fixed.
//
//   expected value = launch value x peer token odds  (the ranking; the
//   12-month odds are shown per row as the timing signal, and farm verdicts
//   are costed against the full expected value over a 90-day hold)
//
// Both models are tested held out, at run time, from the same snapshot:
// 5-fold cross-validation (slug order) and a walk-forward split (train on the
// oldest 60% by listing date, test on the newest 40%). Ablations and shuffled
// placebos are computed the same way and printed on the cover. Terms were
// kept only where they improved the held-out tests during development;
// growth and chain count survive in the value model, the quadratic size term
// does not (it extrapolated giants badly) and is only in the odds model.
//
// Rank ranges come from 200 parametric-bootstrap draws of both coefficient
// vectors (seeded, deterministic): each draw re-scores and re-ranks all 198
// rows, and the row shows its 10th-90th percentile rank.
//
// Farm economics are pro-rata and costed on a standard $1,000 slice held
// 90 days: gross = expected value x ($1,000 / TVL) x 50% eligibility haircut,
// minus gas on the cheapest chain the protocol runs on (14 transactions),
// minus 4%/yr carry on the slice. Net per hour of hands-on time decides the
// verdict: FARM, MARGINAL or SKIP. The haircut, gas table and carry rate are
// stated assumptions, printed in the dashboard, not snapshot facts.

//
// Architecture (v5, mattpocock/skills codebase-design discipline): the radar
// is deep modules behind small interfaces, one seam each —
//   snapshot.ts    input types, age arithmetic
//   lanes.ts       ranked / token / set-aside classification
//   numerics.ts    deterministic linear algebra
//   value-model.ts launch-value size curve (fitValue / predictLogValue)
//   odds-model.ts  peer odds + derived 12-month odds
//   evidence.ts    held-out tests computed at run time
//   farm.ts        costed verdicts and steps
//   board.ts       assembly: buildRadar(snapshot), parseSnapshot, boardIssue
// This file is the facade main.ts crosses; the domain language lives in
// GLOSSARY.md and the load-bearing decisions in docs/adr/.

export { MODEL_VERSION, SnapshotError, ageDays, type Snapshot, type SnapshotProtocol } from './snapshot.ts';
export { hasToken, laneOf, setAsideReason, type Lane } from './lanes.ts';
export { odds12m } from './odds-model.ts';
export type { Evidence } from './evidence.ts';
export { FARM, farmEconomics, farmSteps, type FarmEconomics } from './farm.ts';
export { boardIssue, buildRadar, dataScript, parseSnapshot, type BoardRow, type RadarData } from './board.ts';
