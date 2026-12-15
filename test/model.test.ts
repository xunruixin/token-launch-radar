import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  ageDays,
  buildRadar,
  isProductOfLiveToken,
  MODEL,
  parseSnapshot,
  peerMultiples,
  recordsNoToken,
  scoreProtocol,
  validateBoard,
  type Snapshot,
  type SnapshotProtocol,
} from '../lib/model.ts';

function proto(overrides: Partial<SnapshotProtocol>): SnapshotProtocol {
  return {
    slug: 'p',
    name: 'Protocol',
    category: 'Dexs',
    chains: ['Ethereum'],
    tvl_usd: 10_000_000,
    change_7d: 0,
    mcap_usd: null,
    listed_at: '2023-12-14',
    gecko_id: null,
    symbol: null,
    ...overrides,
  };
}

function snapshot(protocols: SnapshotProtocol[], overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    as_of: '2026-12-14',
    source: 'test',
    floor_usd: 0,
    protocols,
    watchlist: [],
    ...overrides,
  };
}

test('recordsNoToken requires all three token fields to be empty', () => {
  assert.equal(recordsNoToken(proto({})), true);
  assert.equal(recordsNoToken(proto({ symbol: 'ABC' })), false);
  assert.equal(recordsNoToken(proto({ gecko_id: 'abc' })), false);
  assert.equal(recordsNoToken(proto({ mcap_usd: 1 })), false);
});

test('isProductOfLiveToken filters wrapped/staked/bridged/exchange products', () => {
  assert.equal(isProductOfLiveToken(proto({ name: 'Wrapped Ether' })), true);
  assert.equal(isProductOfLiveToken(proto({ name: 'Staked ETH Vault' })), true);
  assert.equal(isProductOfLiveToken(proto({ name: 'Acme', category: 'Bridge' })), true);
  assert.equal(isProductOfLiveToken(proto({ name: 'Acme', category: 'Liquid Staking' })), true);
  assert.equal(isProductOfLiveToken(proto({ name: 'Binance Earn' })), true);
  assert.equal(isProductOfLiveToken(proto({ name: 'Acme V3' })), true);
  assert.equal(isProductOfLiveToken(proto({ name: 'Acme Dex', category: 'Dexs' })), false);
});

test('ageDays handles missing and future listing dates', () => {
  assert.equal(ageDays(proto({ listed_at: null }), '2026-12-14'), null);
  assert.equal(ageDays(proto({ listed_at: '2026-12-14' }), '2026-12-14'), 0);
  assert.equal(ageDays(proto({ listed_at: '2025-12-14' }), '2026-12-14'), 365);
  assert.equal(ageDays(proto({ listed_at: '2027-01-01' }), '2026-12-14'), 0);
});

test('peerMultiples: category median shrunk toward the global median', () => {
  const snap = snapshot([
    proto({ slug: 'a', category: 'Dexs', tvl_usd: 100, mcap_usd: 200, symbol: 'A' }), // 2.0x
    proto({ slug: 'b', category: 'Dexs', tvl_usd: 100, mcap_usd: 100, symbol: 'B' }), // 1.0x
    proto({ slug: 'c', category: 'Lending', tvl_usd: 100, mcap_usd: 50, symbol: 'C' }), // 0.5x
    proto({ slug: 'd', category: 'Dexs' }), // pre-token, ignored as a peer
  ]);
  const { global, byCategory } = peerMultiples(snap);
  assert.equal(global, 1); // median of [2, 1, 0.5]
  // Dexs: median 1.5, weight 2/(2+4)=1/3 -> 1/3*1.5 + 2/3*1
  assert.ok(Math.abs(byCategory.get('Dexs')! - (1 / 3) * 1.5 - (2 / 3) * 1) < 1e-12);
  // Lending: median 0.5, weight 1/5 -> 0.2*0.5 + 0.8*1
  assert.ok(Math.abs(byCategory.get('Lending')! - 0.9) < 1e-12);
});

test('peerMultiples falls back to 1.0 when there are no live peers', () => {
  const { global, byCategory } = peerMultiples(snapshot([proto({})]));
  assert.equal(global, 1);
  assert.equal(byCategory.size, 0);
});

test('momentum is clamped to -50%..+100% with weight 0.6', () => {
  const snap = snapshot([]);
  const multiples = { global: 1, byCategory: new Map<string, number>() };
  const hot = scoreProtocol(proto({ change_7d: 250 }), snap, multiples, new Set());
  const cold = scoreProtocol(proto({ change_7d: -80 }), snap, multiples, new Set());
  const unknown = scoreProtocol(proto({ change_7d: null }), snap, multiples, new Set());
  assert.equal(hot.momentum_factor, 1 + MODEL.momentum_weight * 1); // +100% cap
  assert.equal(cold.momentum_factor, 1 + MODEL.momentum_weight * -0.5); // -50% floor
  assert.equal(unknown.momentum_factor, 1); // missing data is neutral
});

test('track record runs 0.70 (new) to 1.00 (3+ years), unknown age is 0.85', () => {
  const snap = snapshot([]);
  const multiples = { global: 1, byCategory: new Map<string, number>() };
  const fresh = scoreProtocol(proto({ listed_at: '2026-12-14' }), snap, multiples, new Set());
  const veteran = scoreProtocol(proto({ listed_at: '2020-01-01' }), snap, multiples, new Set());
  const unknown = scoreProtocol(proto({ listed_at: null }), snap, multiples, new Set());
  assert.equal(fresh.track_factor, MODEL.track_floor);
  assert.equal(veteran.track_factor, MODEL.track_floor + MODEL.track_span);
  assert.equal(unknown.track_factor, MODEL.unknown_age_factor);
});

test('breadth adds 3% per extra chain, capped at 5 extra chains', () => {
  const snap = snapshot([]);
  const multiples = { global: 1, byCategory: new Map<string, number>() };
  const one = scoreProtocol(proto({ chains: ['Ethereum'] }), snap, multiples, new Set());
  const three = scoreProtocol(proto({ chains: ['Ethereum', 'Base', 'Arbitrum'] }), snap, multiples, new Set());
  const many = scoreProtocol(
    proto({ chains: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] }),
    snap,
    multiples,
    new Set(),
  );
  assert.equal(one.breadth_factor, 1);
  assert.ok(Math.abs(three.breadth_factor - 1.06) < 1e-12);
  assert.ok(Math.abs(many.breadth_factor - 1.15) < 1e-12);
});

test('buildRadar ranks by implied value and applies filters, floor and limit', () => {
  const text = readFileSync(new URL('./fixtures/snapshot.json', import.meta.url), 'utf8');
  const snap = parseSnapshot(text);
  const { board, radar } = buildRadar(snap);
  const slugs = board.map((r) => r.slug);
  // Wrapped/bridge products and the below-floor protocol are excluded;
  // live protocols never appear on the board.
  assert.deepEqual(new Set(slugs), new Set(['alpha-dex', 'beta-lending', 'gamma-yield']));
  assert.equal(radar.meta.candidates_total, 3);
  assert.equal(board[0]!.rank, 1);
  for (let i = 1; i < board.length; i++) {
    assert.ok(board[i]!.implied_value_usd <= board[i - 1]!.implied_value_usd, 'implied value non-increasing');
  }
  assert.equal(board.find((r) => r.slug === 'alpha-dex')!.on_watchlist, true);
  assert.ok(board.every((r) => r.farm_steps.length >= 3));
  assert.equal(validateBoard(board, snap), null);

  const limited = buildRadar(snap, { limit: 2 });
  assert.equal(limited.board.length, 2);
  assert.equal(limited.radar.meta.candidates_total, 3);
  assert.equal(limited.radar.meta.board_size, 2);
});

test('parseSnapshot defaults optional fields', () => {
  const snap = parseSnapshot(JSON.stringify({ protocols: [] }));
  assert.equal(snap.floor_usd, 0);
  assert.deepEqual(snap.watchlist, []);
  assert.throws(() => parseSnapshot(JSON.stringify({})), /protocols must be an array/);
});

test('validateBoard rejects duplicate slugs and rising implied values', () => {
  const snap = snapshot([proto({ slug: 'a' }), proto({ slug: 'b', tvl_usd: 20_000_000 })]);
  const { board } = buildRadar(snap);
  assert.equal(validateBoard(board, snap), null);
  const dup = [...board, { ...board[0]!, rank: board.length + 1 }];
  assert.match(validateBoard(dup, snap)!, /duplicate slug/);
  const rising = board.map((r) => ({ ...r })).reverse().map((r, i) => ({ ...r, rank: i + 1 }));
  if (rising.length > 1 && rising[0]!.implied_value_usd !== rising[1]!.implied_value_usd) {
    assert.match(validateBoard(rising, snap)!, /rises with rank/);
  }
  assert.match(validateBoard([], snap)!, /empty/);
});
