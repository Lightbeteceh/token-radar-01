// Launch-value module: Huber-robust ridge size curve. Interface is
// fitValue(train, asOf) -> ValueFit and predictLogValue(fit, protocol);
// features, penalties and IRLS rounds stay inside.

import { ageDays, type SnapshotProtocol } from './snapshot.ts';
import { clip, dot, finite, invert, median, solve } from './numerics.ts';

export interface ValueFit {
  w: number[];
  categories: string[];
  cov: number[][];
  sigma: number;
}

function valueFeatures(p: SnapshotProtocol, asOf: string, categories: string[], full: boolean): number[] {
  const age = ageDays(asOf, p.listed_at);
  const x = [1, Math.log(Math.max(1, p.tvl_usd))];
  if (full) {
    x.push(
      Math.log1p(age ?? 365),
      age === null ? 1 : 0,
      clip(finite(p.change_7d, 0), -50, 100) / 100,
      Math.log1p(p.chains.length),
    );
    const cat = p.category ?? 'Other';
    for (const c of categories) x.push(cat === c ? 1 : 0);
  }
  return x;
}

export function fitValue(train: SnapshotProtocol[], asOf: string, full = true): ValueFit {
  const categories = full ? [...new Set(train.map((p) => p.category ?? 'Other'))].sort() : [];
  const X = train.map((p) => valueFeatures(p, asOf, categories, full));
  const y = train.map((p) => Math.log(p.mcap_usd!));
  const n = X[0]!.length;
  const ridge = 1;
  let weights = new Array(train.length).fill(1);
  let w = new Array(n).fill(0);
  let XtX: number[][] = [];
  for (let iter = 0; iter < 3; iter++) {
    XtX = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) =>
        X.reduce((s, row, k) => s + weights[k]! * row[i]! * row[j]!, 0) +
        (i === j && i > 0 ? ridge : 0),
      ),
    );
    const Xty = Array.from({ length: n }, (_, i) =>
      X.reduce((s, row, k) => s + weights[k]! * row[i]! * y[k]!, 0),
    );
    w = solve(XtX, Xty);
    const resid = X.map((row, k) => y[k]! - dot(w, row));
    const mad = median(resid.map((r) => Math.abs(r - median(resid)))) * 1.4826 || 1;
    weights = resid.map((r) => (Math.abs(r) <= 1.345 * mad ? 1 : (1.345 * mad) / Math.abs(r)));
  }
  const resid = X.map((row, k) => y[k]! - dot(w, row));
  // Robust scale, consistent with the Huber fit: RMS would let the handful of
  // dust-market-cap outliers inflate every coefficient's covariance.
  const sigma = median(resid.map((r) => Math.abs(r - median(resid)))) * 1.4826 || 1;
  const inv = invert(XtX);
  const cov = inv.map((row) => row.map((v) => v * sigma * sigma));
  return { w, categories, cov, sigma };
}

export const predictLogValue = (fit: ValueFit, p: SnapshotProtocol, asOf: string, w = fit.w) =>
  dot(w, valueFeatures(p, asOf, fit.categories, fit.categories.length > 0));

