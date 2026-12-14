// Interface tests: cross the same seams callers do (lib/model.ts facade).
// Run: node --test test/radar.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageDays, laneOf, parseSnapshot, setAsideReason, SnapshotError } from '../lib/model.ts';

const proto = (over: Record<string, unknown>) => ({
  slug: 'x', name: 'X', category: 'Dexs', chains: ['Base'], tvl_usd: 1e7,
  change_7d: 0, mcap_usd: null, listed_at: '2025-01-01', gecko_id: null,
  symbol: null, ...over,
}) as never;

test('lanes: token, ranked and set-aside are exhaustive and exclusive', () => {
  assert.equal(laneOf(proto({ symbol: 'X' })), 'token');
  assert.equal(laneOf(proto({})), 'ranked');
  assert.equal(laneOf(proto({ category: 'Bridge' })), 'set-aside');
  assert.equal(setAsideReason(proto({ name: 'Pool V2' })), 'versioned pool');
  assert.equal(setAsideReason(proto({})), null);
});

test('ageDays: whole days, null when unlisted or unparseable', () => {
  assert.equal(ageDays('2026-11-14', '2026-11-04'), 10);
  assert.equal(ageDays('2026-11-14', null), null);
  assert.equal(ageDays('2026-11-14', 'not-a-date'), null);
});

test('parseSnapshot: rejects malformed input with SnapshotError', () => {
  assert.throws(() => parseSnapshot('{}'), SnapshotError);
  assert.throws(() => parseSnapshot('not json'), SnapshotError);
});
