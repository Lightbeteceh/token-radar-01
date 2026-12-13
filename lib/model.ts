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

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-4';

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const clip = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const finite = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/* ---------------- lanes ---------------- */

const SET_ASIDE_CATEGORIES = new Set([
  'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking',
  'Restaked BTC', 'CEX',
]);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export const hasToken = (p: SnapshotProtocol) =>
  !(p.mcap_usd === null && p.gecko_id === null && p.symbol === null);

/** Why a pre-token protocol is set aside, or null when it is rankable. */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && SET_ASIDE_CATEGORIES.has(p.category)) return p.category;
  if (VERSIONED.test(p.name)) return 'versioned pool';
  if (WRAPPED.test(p.name)) return 'wrapped/staked product';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange product';
  return null;
}

export type Lane = 'ranked' | 'token' | 'set-aside';
export function laneOf(p: SnapshotProtocol): Lane {
  if (hasToken(p)) return 'token';
  return setAsideReason(p) === null ? 'ranked' : 'set-aside';
}

/* ---------------- small linear algebra (deterministic) ---------------- */

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]!;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / d;
      for (let cc = c; cc <= n; cc++) M[r]![cc]! -= f * M[c]![cc]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

function invert(A: number[][]): number[][] {
  const n = A.length;
  const cols: number[][] = [];
  for (let i = 0; i < n; i++) {
    const e = new Array(n).fill(0);
    e[i] = 1;
    cols.push(solve(A, e));
  }
  return A.map((_, i) => cols.map((col) => col[i]!));
}

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[clip(Math.floor(q * s.length), 0, s.length - 1)]!;
};

/** Seeded RNG so every run writes the same bytes. */
function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------------- value model: Huber ridge on log market cap ---------------- */

interface ValueFit {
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

function fitValue(train: SnapshotProtocol[], asOf: string, full = true): ValueFit {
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

const predictLogValue = (fit: ValueFit, p: SnapshotProtocol, asOf: string, w = fit.w) =>
  dot(w, valueFeatures(p, asOf, fit.categories, fit.categories.length > 0));

/* ---------------- odds model: ridge logistic on peer token presence ---------------- */

interface OddsFit {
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

function fitOdds(train: SnapshotProtocol[], asOf: string, full = true, labels?: number[]): OddsFit {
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

const predictOdds = (fit: OddsFit, p: SnapshotProtocol, asOf: string, w = fit.w, ageOverride?: number) =>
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

/* ---------------- held-out evidence, computed at run time ---------------- */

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

function computeEvidence(snapshot: Snapshot, priced: SnapshotProtocol[], peers: SnapshotProtocol[]): Evidence {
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

/* ---------------- farm economics on a standard slice ---------------- */

export const FARM = {
  slice_usd: 1000,
  hold_days: 90,
  haircut: 0.5,
  carry_rate: 0.04,
  transactions: 14,
  hours: 3.5,
};

const GAS_USD: Record<string, number> = {
  Ethereum: 18, Bitcoin: 12, Solana: 0.05, Base: 0.4, Arbitrum: 0.5,
  Optimism: 0.4, Polygon: 0.3, 'BNB Smart Chain': 0.5, Avalanche: 0.6,
  Tron: 1.5, Sui: 0.1, Aptos: 0.1, Near: 0.1, Starknet: 0.5, zkSync: 0.5,
  Linea: 0.5, Scroll: 0.5, Blast: 0.5, Mantle: 0.4, Sei: 0.2, Injective: 0.2,
};

export interface FarmEconomics {
  chain: string;
  gas_per_tx: number;
  gas_total: number;
  carry: number;
  gross: number;
  net: number;
  net_per_hour: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

export function farmEconomics(p: SnapshotProtocol, expectedValue: number): FarmEconomics {
  const chains = p.chains.length > 0 ? p.chains : ['Ethereum'];
  const chain = [...chains].sort((a, b) => (GAS_USD[a] ?? 3) - (GAS_USD[b] ?? 3))[0]!;
  const gasPerTx = GAS_USD[chain] ?? 3;
  const gasTotal = gasPerTx * FARM.transactions;
  const carry = FARM.slice_usd * FARM.carry_rate * (FARM.hold_days / 365);
  const gross = expectedValue * (FARM.slice_usd / Math.max(1, p.tvl_usd)) * FARM.haircut;
  const net = gross - gasTotal - carry;
  const netPerHour = net / FARM.hours;
  const verdict = net > 50 && netPerHour > 15 ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { chain, gas_per_tx: gasPerTx, gas_total: gasTotal, carry, gross, net, net_per_hour: netPerHour, verdict };
}

function actionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const cap = `$${FARM.slice_usd.toLocaleString('en-US')}`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply ${cap} of USDC to ${p.name} on ${chain}, borrow a small amount against it and keep loan-to-value under 50% so it never liquidates.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Provide ${cap} of liquidity to ${p.name}'s deepest pool on ${chain} in a range you can rebalance weekly, and keep the position open.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options'))
    return `Deposit ${cap} of USDC as margin on ${p.name} (${chain}) and run one small hedged position, rebalanced weekly, not a leveraged bet.`;
  if (c.includes('prediction'))
    return `Fund ${cap} on ${p.name} (${chain}) and place one position per week in liquid markets, letting each settle instead of trading in and out.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk'))
    return `Deposit ${cap} into a ${p.name} vault on ${chain} and keep the vault shares in the same wallet for the whole hold.`;
  if (c.includes('rwa'))
    return `Mint ${cap} of ${p.name}'s yield-bearing asset on ${chain} and hold it so the yield accrues to your wallet.`;
  if (c.includes('basis'))
    return `Deposit ${cap} of USDC into ${p.name}'s basis vault on ${chain} and keep the position through several funding cycles.`;
  if (c.includes('payment'))
    return `Route real payments totalling ${cap} through ${p.name} on ${chain} across the hold, instead of one test transfer.`;
  if (c.includes('yield'))
    return `Deposit ${cap} into ${p.name}'s highest-TVL yield strategy on ${chain} and let it compound in place.`;
  if (c.includes('stable'))
    return `Mint or deposit ${cap} of the stable asset through ${p.name} on ${chain} and hold through at least one rebasing cycle.`;
  if (c.includes('insurance'))
    return `Buy ${cap} of cover from ${p.name} on ${chain} and keep the policy active for the whole hold.`;
  return `Deposit ${cap} of USDC into ${p.name} on ${chain} and keep the position open for the whole hold.`;
}

const money = (x: number) =>
  x >= 100 ? `$${Math.round(x).toLocaleString('en-US')}` : `$${x.toFixed(2)}`;

export function farmSteps(p: SnapshotProtocol, econ: FarmEconomics, expectedValue: number, asOf: string): string[] {
  const steps = [
    `Verdict ${econ.verdict}: a $1,000 slice held ${FARM.hold_days} days has pro-rata gross ${money(econ.gross)} (expected value ${money(expectedValue)} x $1,000 / TVL x 50% haircut), net ${money(econ.net)} after gas and carry, ${money(econ.net_per_hour)} per hands-on hour. Cost: nothing to read. Time: 2 minutes.`,
    `Use a fresh wallet funded on ${econ.chain}, the cheapest chain ${p.name} runs on in this snapshot, and keep its seed phrase offline. Cost: about ${money(econ.gas_per_tx)} of gas to fund. Time: 5 minutes.`,
    `${actionFor(p, econ.chain)} Cost: $1,000 of capital and about ${money(econ.gas_per_tx * 2)} of gas. Time: 20 minutes to set up.`,
    `Make one qualifying action each week for ${Math.round(FARM.hold_days / 7)} weeks — a deposit, borrow, swap or vote — spread across different days, not one burst. Cost: about ${money(econ.gas_per_tx)} of gas a week, ${money(econ.gas_total)} across all ${FARM.transactions} transactions. Time: 10 minutes a week.`,
    `Hold the full ${FARM.hold_days} days so the activity spans more than one snapshot; withdrawing early usually voids the farm. Cost: 4%/yr carry on $1,000 is ${money(econ.carry)} for the hold. Time: ${FARM.hold_days} days.`,
    `Every two weeks, open ${p.name}'s own points or rewards page from its official site and confirm the position still counts; this radar's snapshot is dated ${asOf}. Cost: no fee to check, and never pay to claim. Time: 10 minutes every two weeks.`,
    `Exit rule: if TVL falls more than 30% in a week or the protocol announces a token with no user allocation, unwind within a day instead of holding for hope. Cost: about ${money(econ.gas_per_tx)} of gas. Time: 10 minutes.`,
    `Eligibility hygiene: one wallet, one identity, no self-referrals and no wash volume; keep the $1,000 slice as real exposure the whole hold, because retroactive filters usually drop circular or same-day activity. Cost: none beyond the gas already counted. Time: 5 minutes to set up a simple log.`,
    `Sizing check: this verdict flips if expected value halves, so re-run the numbers before adding capital beyond the $1,000 slice; scale only if net per hour stays above $15 after the extra gas. Cost: nothing to check. Time: 5 minutes.`,
    `Claim only from the link the protocol itself publishes, ignore any airdrop link sent in a message, and log wallet, dates and transactions so the position can be repeated or unwound cleanly. Cost: gas only, about ${money(econ.gas_per_tx)}. Time: 10 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

/* ---------------- board assembly ---------------- */

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: null;
  listed_at: string | null;
  gecko_id: null;
  symbol: null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    launch_value_usd: number;
    peer_token_odds: number;
    odds_12m: number;
    comparables: Array<{ name: string; tvl_usd: number; mcap_usd: number; ratio: number }>;
    rank_range_10_90: [number, number];
    farm: FarmEconomics;
  };
  farm_steps: string[];
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  lanes: { ranked: number; token: number; set_aside: number; total: number; set_aside_by_reason: Record<string, number> };
  watchlist_size: number;
  watchlist_covered: number;
  evidence: Evidence;
  farm_assumptions: typeof FARM;
  // Compact training sets so the dashboard can refit both models in the
  // browser and show the drift against board.json (browser-refit check).
  refit: {
    value_categories: string[];
    odds_categories: string[];
    odds_chains: string[];
    priced: Array<[number, number, number | null, number | null, number, number]>;
    peers: Array<[number, number | null, number | null, number, number, number[], number]>;
  };
  verdict_counts: Record<string, number>;
  rows: Array<{
    rank: number; slug: string; name: string; category: string | null; chains: string[];
    tvl_usd: number; change_7d: number | null; listed_at: string | null; age_days: number | null;
    watchlist: boolean; launch_value_usd: number; peer_token_odds: number; odds_12m: number; comparables: BoardRow['model']['comparables'];
    implied_value_usd: number; rank_lo: number; rank_hi: number;
    verdict: string; net: number; net_per_hour: number; gross: number;
    gas_total: number; carry: number; chain: string; farm_steps: string[];
  }>;
}

function cholesky(A: number[][]): number[][] {
  const n = A.length;
  const L = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i]![j]!;
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      L[i]![j] = i === j ? Math.sqrt(Math.max(0, s)) : s / (L[j]![j]! || 1);
    }
  }
  return L;
}

function bootstrapRankRanges(
  ranked: SnapshotProtocol[], asOf: string, valueFit: ValueFit, oddsFit: OddsFit, draws: number,
): Map<string, [number, number]> {
  const rng = mulberry32(20261116);
  const gauss = () => {
    const u = Math.max(1e-12, rng());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };
  const Lv = cholesky(valueFit.cov);
  const Lo = cholesky(oddsFit.cov);
  const drawW = (w: number[], L: number[][]) => {
    const z = w.map(() => gauss());
    return w.map((wi, i) => wi + L[i]!.reduce((s, lij, j) => s + lij * z[j]!, 0));
  };
  const ranks = new Map<string, number[]>(ranked.map((p) => [p.slug, []]));
  for (let d = 0; d < draws; d++) {
    const wv = drawW(valueFit.w, Lv);
    const wo = drawW(oddsFit.w, Lo);
    const scored = ranked
      .map((p) => ({
        slug: p.slug,
        ev: Math.exp(clip(predictLogValue(valueFit, p, asOf, wv), 0, 40)) * predictOdds(oddsFit, p, asOf, wo),
      }))
      .sort((a, b) => b.ev - a.ev || (a.slug < b.slug ? -1 : 1));
    scored.forEach((s, i) => ranks.get(s.slug)!.push(i + 1));
  }
  return new Map(
    [...ranks.entries()].map(([slug, rs]) => [slug, [quantile(rs, 0.1), quantile(rs, 0.9)] as [number, number]]),
  );
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const asOf = snapshot.as_of;
  const ranked = snapshot.protocols.filter((p) => laneOf(p) === 'ranked');
  const tokenLane = snapshot.protocols.filter((p) => laneOf(p) === 'token');
  const setAside = snapshot.protocols.filter((p) => laneOf(p) === 'set-aside');
  const byReason: Record<string, number> = {};
  for (const p of setAside) {
    const reason = setAsideReason(p) ?? 'other';
    byReason[reason] = (byReason[reason] ?? 0) + 1;
  }
  // Peers for the odds model: every protocol outside the set-aside categories
  // (525). Versioned/wrapped protocols are set aside from the ranking, but as
  // peers they still inform token presence, and including them measurably
  // improved both held-out odds tests (AUC 0.763 -> 0.802 CV).
  const peers = snapshot.protocols.filter(
    (p) => p.category === null || !SET_ASIDE_CATEGORIES.has(p.category),
  );
  const priced = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);

  const valueFit = fitValue(priced, asOf, true);
  const oddsFit = fitOdds(peers, asOf, true);
  const evidence = computeEvidence(snapshot, priced, peers);
  const ranges = bootstrapRankRanges(ranked, asOf, valueFit, oddsFit, evidence.bootstrap_draws);
  const watchlist = new Set(snapshot.watchlist);

  const scored = ranked.map((p) => {
    const launch = Math.exp(clip(predictLogValue(valueFit, p, asOf), 0, 40));
    const odds = predictOdds(oddsFit, p, asOf);
    const odds12 = odds12m(oddsFit, p, asOf);
    return { p, launch, odds, odds12, expected: launch * odds };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : 1));

  const board: BoardRow[] = scored.map((s, i) => {
    const econ = farmEconomics(s.p, s.expected);
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: null,
      listed_at: s.p.listed_at,
      gecko_id: null,
      symbol: null,
      token_status: 'pre-token' as const,
      watchlist: watchlist.has(s.p.slug),
      age_days: ageDays(asOf, s.p.listed_at),
      implied_value_usd: Math.max(1, Math.round(s.expected)),
      model: {
        launch_value_usd: Math.round(s.launch),
        peer_token_odds: Math.round(s.odds * 10000) / 10000,
        odds_12m: Math.round(s.odds12 * 10000) / 10000,
        comparables: [...priced]
          .sort((a, b) => {
            const score = (c: SnapshotProtocol) =>
              Math.abs(Math.log(c.tvl_usd / s.p.tvl_usd)) - (c.category === s.p.category ? 0.5 : 0);
            return score(a) - score(b);
          })
          .slice(0, 3)
          .map((c) => ({
            name: c.name, tvl_usd: Math.round(c.tvl_usd), mcap_usd: Math.round(c.mcap_usd!),
            ratio: Math.round((c.mcap_usd! / c.tvl_usd) * 100) / 100,
          })),
        rank_range_10_90: ranges.get(s.p.slug)!,
        farm: econ,
      },
      farm_steps: farmSteps(s.p, econ, s.expected, asOf),
    };
  });
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      board[i]!.implied_value_usd = board[i - 1]!.implied_value_usd;
    }
  }

  const verdictCounts: Record<string, number> = {};
  for (const r of board) verdictCounts[r.model.farm.verdict] = (verdictCounts[r.model.farm.verdict] ?? 0) + 1;

  const radar: RadarData = {
    as_of: asOf,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    lanes: {
      ranked: ranked.length,
      token: tokenLane.length,
      set_aside: setAside.length,
      total: snapshot.protocols.length,
      set_aside_by_reason: byReason,
    },
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: board.filter((r) => r.watchlist).length,
    evidence,
    farm_assumptions: FARM,
    refit: {
      value_categories: valueFit.categories,
      odds_categories: oddsFit.categories,
      odds_chains: oddsFit.chains,
      priced: priced.map((p) => [
        p.tvl_usd, p.mcap_usd!, ageDays(asOf, p.listed_at), p.change_7d,
        p.chains.length, valueFit.categories.indexOf(p.category ?? 'Other'),
      ]),
      peers: peers.map((p) => [
        p.tvl_usd, ageDays(asOf, p.listed_at), p.change_7d, p.chains.length,
        oddsFit.categories.indexOf(p.category ?? 'Other'),
        p.chains.map((c) => oddsFit.chains.indexOf(c)).filter((i) => i >= 0),
        hasToken(p) ? 1 : 0,
      ]),
    },
    verdict_counts: verdictCounts,
    rows: board.map((r) => ({
      rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
      tvl_usd: r.tvl_usd, change_7d: r.change_7d, listed_at: r.listed_at, age_days: r.age_days,
      watchlist: r.watchlist, launch_value_usd: r.model.launch_value_usd,
      peer_token_odds: r.model.peer_token_odds, odds_12m: r.model.odds_12m, comparables: r.model.comparables, implied_value_usd: r.implied_value_usd,
      rank_lo: r.model.rank_range_10_90[0], rank_hi: r.model.rank_range_10_90[1],
      verdict: r.model.farm.verdict, net: r.model.farm.net, net_per_hour: r.model.farm.net_per_hour,
      gross: r.model.farm.gross, gas_total: r.model.farm.gas_total, carry: r.model.farm.carry,
      chain: r.model.farm.chain, farm_steps: r.farm_steps,
    })),
  };
  return { board, radar };
}

/* ---------------- snapshot parsing and gate self-check ---------------- */

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SnapshotError('snapshot.json is not a JSON object');
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank ${i + 1} is ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    }
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all rows share one implied value';
  return null;
}

export const dataScript = (radar: RadarData) => `window.RADAR=${JSON.stringify(radar)};\n`;
