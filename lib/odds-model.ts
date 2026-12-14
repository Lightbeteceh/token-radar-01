// Peer-odds module: ridge logistic for token presence, plus the derived
// 12-month hazard odds. Interface is fitOdds / predictOdds / odds12m.

import { ageDays, type SnapshotProtocol } from './snapshot.ts';
import { clip, dot, finite, invert, solve } from './numerics.ts';
import { hasToken } from './lanes.ts';

export interface OddsFit {
  w: number[];
  categories: string[];
  chains: string[];
  cov: number[][];
}

function oddsFeatures(
  p: SnapshotProtocol, asOf: string, categories: string[], chains: string[], full: boolean,
  ageOverride?: number,
): number[] {
  const age = ageOverride ?? ageDays(asOf, p.listed_at);
  const lt = Math.log(Math.max(1, p.tvl_usd) / 1e7);
  const x = [1, lt];
  if (!full) {
    x.push(Math.log1p(age ?? 365) / 7, age === null ? 1 : 0);
    return x;
  }
  const growth = clip(finite(p.change_7d, 0), -50, 100) / 100;
  const logAge = Math.log1p(age ?? 365) / 7;
  x.push(
    (lt * lt) / 10,
    logAge,
    logAge * logAge,
    age === null ? 1 : 0,
    Math.log1p(p.chains.length),
    growth,
    Math.abs(growth),
  );
  const cat = p.category ?? 'Other';
  for (const c of categories) x.push(cat === c ? 1 : 0);
  for (const c of chains) x.push(p.chains.includes(c) ? 1 : 0);
  return x;
}

export function fitOdds(train: SnapshotProtocol[], asOf: string, full = true, labels?: number[]): OddsFit {
  const categories = full ? [...new Set(train.map((p) => p.category ?? 'Other'))].sort() : [];
  const chainCounts = new Map<string, number>();
  for (const p of train) for (const c of p.chains) chainCounts.set(c, (chainCounts.get(c) ?? 0) + 1);
  const chains = full
    ? [...chainCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 20).map(([c]) => c)
    : [];
  const X = train.map((p) => oddsFeatures(p, asOf, categories, chains, full));
  const y = labels ?? train.map((p) => (hasToken(p) ? 1 : 0));
  const n = X[0]!.length;
  const lam = 0.6;
  let w = new Array(n).fill(0);
  let H: number[][] = [];
  for (let iter = 0; iter < 60; iter++) {
    const g = new Array(n).fill(0);
    H = Array.from({ length: n }, () => new Array(n).fill(0));
    X.forEach((row, k) => {
      const pr = 1 / (1 + Math.exp(-clip(dot(w, row), -30, 30)));
      const v = pr * (1 - pr);
      for (let i = 0; i < n; i++) {
        g[i] += row[i]! * (pr - y[k]!);
        for (let j = 0; j < n; j++) H[i]![j]! += row[i]! * row[j]! * v;
      }
    });
    for (let i = 1; i < n; i++) {
      g[i] += lam * w[i]!;
      H[i]![i]! += lam;
    }
    const delta = solve(H, g);
    w = w.map((wi, i) => wi - delta[i]!);
    if (Math.max(...delta.map(Math.abs)) < 1e-9) break;
  }
  return { w, categories, chains, cov: invert(H) };
}

export const predictOdds = (fit: OddsFit, p: SnapshotProtocol, asOf: string, w = fit.w, ageOverride?: number) =>
  1 / (1 + Math.exp(-clip(dot(w, oddsFeatures(p, asOf, fit.categories, fit.chains, fit.categories.length > 0, ageOverride)), -30, 30)));

/**
 * Implied 12-month launch odds, derived from the fitted peer model: if F(a)
 * is the model share of peers carrying a token at age a, then a protocol
 * still tokenless at age a launches within the next year with model
 * probability (F(a+365) - F(a)) / (1 - F(a)), other features held fixed.
 * It is a derived quantity of the validated peer model, labelled as such;
 * the held-out AUC/Brier on the cover measure the peer model itself.
 */
export function odds12m(fit: OddsFit, p: SnapshotProtocol, asOf: string, w = fit.w): number {
  const age = ageDays(asOf, p.listed_at) ?? 365;
  const now = predictOdds(fit, p, asOf, w, age);
  const inYear = predictOdds(fit, p, asOf, w, age + 365);
  return clip((inYear - now) / Math.max(1e-9, 1 - now), 0.001, 0.95);
}

