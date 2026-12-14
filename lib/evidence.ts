// Evidence module: held-out tests computed at run time (5-fold CV,
// walk-forward, ablations, placebos, calibration). One function crosses
// the seam: computeEvidence(snapshot, priced, peers) -> Evidence.

import type { Snapshot, SnapshotProtocol } from './snapshot.ts';
import { clip, median, mulberry32, quantile } from './numerics.ts';
import { hasToken } from './lanes.ts';
import { fitValue, predictLogValue } from './value-model.ts';
import { fitOdds, predictOdds } from './odds-model.ts';

export interface Evidence {
  priced_n: number;
  peer_n: number;
  value_cv_miss: number;
  value_wf_miss: number;
  value_size_only_cv: number;
  value_size_only_wf: number;
  starter_miss: number;
  value_placebo_cv: number;
  value_band80: number;
  odds_cv_auc: number;
  odds_cv_brier: number;
  odds_wf_auc: number;
  odds_wf_brier: number;
  odds_base_brier: number;
  odds_placebo_auc: number;
  value_slope: number;
  bootstrap_draws: number;
}

function folds<T>(items: T[]): T[][] {
  const out: T[][] = [[], [], [], [], []];
  items.forEach((item, i) => out[i % 5]!.push(item));
  return out;
}

function aucBrier(pred: number[], y: number[]): { auc: number; brier: number } {
  const pos = pred.filter((_, i) => y[i] === 1);
  const neg = pred.filter((_, i) => y[i] === 0);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a > b ? 1 : a === b ? 0.5 : 0;
  return {
    auc: wins / (pos.length * neg.length),
    brier: pred.reduce((s, p, i) => s + (p - y[i]!) ** 2, 0) / pred.length,
  };
}

export function computeEvidence(snapshot: Snapshot, priced: SnapshotProtocol[], peers: SnapshotProtocol[]): Evidence {
  const asOf = snapshot.as_of;
  const bySlug = [...priced].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const valueCv = (full: boolean, shuffled = false) => {
    const errs: number[] = [];
    const rng = mulberry32(20261114);
    const pool = shuffled
      ? bySlug.map((p) => ({ ...p, mcap_usd: bySlug[Math.floor(rng() * bySlug.length)]!.mcap_usd }))
      : bySlug;
    const foldList = folds(pool);
    foldList.forEach((test, fi) => {
      const train = foldList.filter((_, j) => j !== fi).flat();
      const fit = fitValue(train, asOf, full);
      for (const p of test) errs.push(Math.abs(Math.log(p.mcap_usd!) - predictLogValue(fit, p, asOf)));
    });
    return errs;
  };
  const datedPriced = priced.filter((p) => p.listed_at).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const cutP = Math.floor(datedPriced.length * 0.6);
  const valueWf = (full: boolean) => {
    const fit = fitValue(datedPriced.slice(0, cutP), asOf, full);
    const errs = datedPriced.slice(cutP).map((p) => Math.abs(Math.log(p.mcap_usd!) - predictLogValue(fit, p, asOf)));
    return Math.exp(median(errs));
  };
  const cvErrs = valueCv(true);

  const peerBySlug = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const oddsCv = (full: boolean, shuffled = false) => {
    const rng = mulberry32(20261115);
    const labels = peerBySlug.map((p) => (hasToken(p) ? 1 : 0));
    if (shuffled) {
      for (let i = labels.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [labels[i], labels[j]] = [labels[j]!, labels[i]!];
      }
    }
    const pred: number[] = [];
    const y: number[] = [];
    const indexOf = new Map(peerBySlug.map((p, i) => [p.slug, i]));
    const foldList = folds(peerBySlug);
    foldList.forEach((test, fi) => {
      const train = foldList.filter((_, j) => j !== fi).flat();
      const fit = fitOdds(train, asOf, full, train.map((p) => labels[indexOf.get(p.slug)!]!));
      for (const p of test) {
        pred.push(predictOdds(fit, p, asOf));
        y.push(labels[indexOf.get(p.slug)!]!);
      }
    });
    return { ...aucBrier(pred, y), pred, y };
  };
  const datedPeers = peers.filter((p) => p.listed_at).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const cutO = Math.floor(datedPeers.length * 0.6);
  const oddsFitWf = fitOdds(datedPeers.slice(0, cutO), asOf, true);
  const wfTest = datedPeers.slice(cutO);
  const oddsWf = aucBrier(
    wfTest.map((p) => predictOdds(oddsFitWf, p, asOf)),
    wfTest.map((p) => (hasToken(p) ? 1 : 0)),
  );
  const baseRate = peers.filter(hasToken).length / peers.length;
  const oddsCvFull = oddsCv(true);

  return {
    priced_n: priced.length,
    peer_n: peers.length,
    value_cv_miss: Math.exp(median(cvErrs)),
    value_wf_miss: valueWf(true),
    value_size_only_cv: Math.exp(median(valueCv(false))),
    value_size_only_wf: valueWf(false),
    starter_miss: Math.exp(median(priced.map((p) => Math.abs(Math.log(p.mcap_usd!) - Math.log(0.25 * p.tvl_usd))))),
    value_placebo_cv: Math.exp(median(valueCv(true, true))),
    value_band80: Math.exp(quantile(cvErrs, 0.8)),
    odds_cv_auc: oddsCvFull.auc,
    odds_cv_brier: oddsCvFull.brier,
    odds_wf_auc: oddsWf.auc,
    odds_wf_brier: oddsWf.brier,
    odds_base_brier: baseRate * (1 - baseRate),
    odds_placebo_auc: oddsCv(true, true).auc,
    value_slope: fitValue(priced, asOf, true).w[1]!,
    value_scatter: (() => {
      const fit = fitValue(priced, asOf, true);
      return priced.map((p) => [
        Math.round(Math.exp(clip(predictLogValue(fit, p, asOf), 0, 40))),
        Math.round(p.mcap_usd!),
      ] as [number, number]);
    })(),
    odds_calibration: (() => {
      const pairs = oddsCvFull.pred.map((pr, i) => [pr, oddsCvFull.y[i]!] as [number, number])
        .sort((a, b) => a[0] - b[0]);
      const bins: Array<{ pred: number; observed: number; n: number }> = [];
      for (let b = 0; b < 10; b++) {
        const slice = pairs.slice(Math.floor((b * pairs.length) / 10), Math.floor(((b + 1) * pairs.length) / 10));
        bins.push({
          pred: Math.round((slice.reduce((a, x) => a + x[0], 0) / slice.length) * 1000) / 1000,
          observed: Math.round((slice.reduce((a, x) => a + x[1], 0) / slice.length) * 1000) / 1000,
          n: slice.length,
        });
      }
      return bins;
    })(),
    bootstrap_draws: 200,
  };
}

