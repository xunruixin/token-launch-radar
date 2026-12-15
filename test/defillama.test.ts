import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchSnapshot, mapProtocol, snapshotFromDefiLlama } from '../lib/defillama.ts';

const entry = {
  slug: 'acme-dex',
  name: 'Acme Dex',
  symbol: '-',
  category: 'Dexs',
  chains: ['Ethereum', 'Base'],
  tvl: 12_000_000,
  change_7d: 3.5,
  mcap: null,
  gecko_id: null,
  listedAt: 1_700_000_000, // 2023-11-14T22:13:20Z
};

test('mapProtocol normalises DefiLlama fields', () => {
  const p = mapProtocol(entry)!;
  assert.equal(p.slug, 'acme-dex');
  assert.equal(p.symbol, null); // "-" placeholder means no token
  assert.equal(p.tvl_usd, 12_000_000);
  assert.equal(p.change_7d, 3.5);
  assert.equal(p.mcap_usd, null);
  assert.equal(p.listed_at, '2023-11-14');
  assert.deepEqual(p.chains, ['Ethereum', 'Base']);
});

test('mapProtocol keeps a real symbol and tolerates missing fields', () => {
  const p = mapProtocol({ ...entry, symbol: 'ACME', listedAt: undefined, change_7d: null })!;
  assert.equal(p.symbol, 'ACME');
  assert.equal(p.listed_at, null); // unknown age, model uses neutral factor
  assert.equal(p.change_7d, null);
});

test('mapProtocol skips child deployments and unusable entries', () => {
  assert.equal(mapProtocol({ ...entry, parentProtocol: 'parent#acme' }), null);
  assert.equal(mapProtocol({ ...entry, tvl: 0 }), null);
  assert.equal(mapProtocol({ ...entry, tvl: null }), null);
  assert.equal(mapProtocol({ name: 'No Slug', tvl: 100 }), null);
});

test('snapshotFromDefiLlama builds a snapshot with defaults', () => {
  const snap = snapshotFromDefiLlama([entry, { ...entry, slug: 'child', parentProtocol: 'parent#acme' }], {
    asOf: '2026-12-14',
  });
  assert.equal(snap.protocols.length, 1);
  assert.equal(snap.as_of, '2026-12-14');
  assert.equal(snap.floor_usd, 1_000_000);
  assert.match(snap.source, /DefiLlama/);
  assert.throws(() => snapshotFromDefiLlama({ nope: true }), /expected a JSON array/);
  assert.throws(() => snapshotFromDefiLlama([]), /no usable protocols/);
});

test('fetchSnapshot uses the injected fetch and reports HTTP errors clearly', async () => {
  const ok = await fetchSnapshot({
    fetchImpl: async () => new Response(JSON.stringify([entry]), { status: 200 }),
  });
  assert.equal(ok.protocols.length, 1);

  await assert.rejects(
    fetchSnapshot({ fetchImpl: async () => new Response('nope', { status: 503 }) }),
    /HTTP 503.*--input/,
  );
  await assert.rejects(
    fetchSnapshot({
      fetchImpl: async () => {
        throw new Error('socket hang up');
      },
    }),
    /could not reach.*--input/,
  );
});
