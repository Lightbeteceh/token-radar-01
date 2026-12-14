// Lanes module: which of the three lanes a protocol lands in. Deep behind a
// small interface (hasToken / setAsideReason / laneOf); the category set and
// name patterns are implementation, not interface.

import type { SnapshotProtocol } from './snapshot.ts';

export const SET_ASIDE_CATEGORIES = new Set([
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

