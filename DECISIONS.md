# Decisions

## v5 (2026-12-14) — deep modules + ledger redesign, same model
- Architecture per mattpocock/skills codebase-design: lib/model.ts split into
  deep modules, one seam each (snapshot, lanes, numerics, value-model,
  odds-model, evidence, farm, board); lib/model.ts is a re-export facade.
  GLOSSARY.md + docs/adr/0001 record the domain language and the decision.
- Visual redesign after owner review ("terlalu AI slop"): the dark neon
  rounded-card dashboard replaced with a financial-ledger sheet — cream
  paper, black ink, hairline rules, serif display, mono tabular figures,
  square corners, no gradients or glow.
- Model, ranking, verdicts and every held-out number are unchanged from v4
  (board.json byte-identical; verified by diff). Screenshots regenerated
  from the new design. This is a presentation + architecture edition.
- Submit remains gated on the owner's explicit approval after visual review.

## v4 (2026-12-13) — evidence edition, same model
- Value model unchanged from v3: variants tested in private groundwork
  (Huber delta, stacking) won nominally on one split but lost paired
  repeated CV; competitor x1.6-2.1 claims reproduce only under cosmetic
  eval definitions, which we refuse. Honest numbers stay x3.27 / x2.89.
- Added evidence surface: fitted-vs-actual scatter (128 priced), out-of-fold
  odds calibration by decile, nearest priced comparables + sensitivity per
  detail, farm plans 8 -> 10 steps.
- Type: embedded subset woff2 (OFL) Fraunces / Archivo / IBM Plex Mono in
  dashboard/fonts/, copied recursively by main.ts; line system = double
  rules, dotted leaders, vertical specimen rail. Reference: neuform.ai/community.
