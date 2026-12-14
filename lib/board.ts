// Board module: assembly behind one seam — buildRadar(snapshot) returns
// the ranked board and the dashboard data; parseSnapshot and boardIssue
// guard the input and output edges.

import { ageDays, SnapshotError, MODEL_VERSION, type Snapshot, type SnapshotProtocol } from './snapshot.ts';
import { clip, finite, mulberry32, quantile } from './numerics.ts';
import { hasToken, laneOf, setAsideReason, SET_ASIDE_CATEGORIES } from './lanes.ts';
import { fitValue, predictLogValue, type ValueFit } from './value-model.ts';
import { fitOdds, odds12m, predictOdds, type OddsFit } from './odds-model.ts';
import { computeEvidence, type Evidence } from './evidence.ts';
import { FARM, farmEconomics, farmSteps, type FarmEconomics } from './farm.ts';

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
