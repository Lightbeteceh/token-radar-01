# DECISIONS.md — token-radar-01

## 2026-12-12 — v2 model "radar-3" (gap analysis vs live top 10)
- Gap vs v1: v1 ranked 226 rows with a category-multiple model, no held-out
  evidence, no odds component, no rank ranges, farm plans without verdict
  economics, dossier 781 KB. Live top 10 all show 758 accounted / ~198 ranked /
  size-curve × peer odds / held-out tests / costed verdicts / evidence cover.
- Lanes are exact, not chosen: pre-token 342 = 198 rankable + 144 set aside
  (CEX 42, Liquid Staking 38, Bridge 28, Canonical Bridge 15, versioned 11,
  wrapped/staked 5, Liquid Restaking 3, Restaked BTC 2); token lane 416.
- Launch value: Huber ridge log(mcap) on log TVL + log age + age-unknown +
  growth + log chains + category effects, 128 priced protocols. Kept terms
  beat size-only on both held-out tests (CV ×3.27 vs ×3.58, walk-forward
  ×2.89 vs ×3.14). Quadratic size term rejected: better CV, worse
  walk-forward and bad giant extrapolation. Category offset with a free
  coefficient rejected (coefficient ≈3, overfit); one-hot ridge instead.
- Peer odds: ridge logistic (λ=1) with category + top-12 chain effects beat
  the compact feature set on both tests (AUC 0.763/0.703 vs 0.740/0.696).
  Labelled a proxy: cross-section "already carries a token", not a validated
  12-month launch probability. Competitor AUC ≈0.84 claims could not be
  reproduced from the snapshot under any label/peer set tried; our numbers
  are the ones our own run produces.
- Rank ranges: 200 parametric-bootstrap draws of both coefficient vectors
  (robust sigma for the value model), seeded for byte-identical runs.
- Farm verdicts: $1,000 slice, 90 days, pro-rata gross × 50% haircut, gas on
  cheapest chain (assumed table), 4%/yr carry, 3.5 hands-on hours.
  FARM = net > $50 and > $15/hr; MARGINAL = net > $0; else SKIP.
- Screenshots as JPEG q68 (~130 KB each) instead of PNG (~250 KB) to shrink
  the dossier for the byte-size tie-breaker; zoom-checked readable.
- Conformal 80% band (÷/×16) computed but not displayed: honest, yet it
  measures the dust-mcap tail, not the board's ordering quality; the median
  miss is the displayed held-out statistic.

## 2026-11-17 — v1 model "radar-2"
- Category median mcap/TVL shrunk to global median, growth/maturity/chain
  multipliers, 226 rows. Submitted; outside live top 50 by 2026-12-12.
  Kept untouched on master as the fallback entry.
