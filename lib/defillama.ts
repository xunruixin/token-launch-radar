// token-launch-radar — live data from the free DefiLlama API.
//
// Endpoint: GET https://api.llama.fi/protocols (no API key required).
// Each entry carries slug, name, symbol, category, chains, tvl, change_7d,
// mcap and gecko_id; listedAt (Unix seconds) is present on most but not all
// entries. Field mapping into the model's Snapshot shape:
//
//   slug      <- slug
//   name      <- name
//   category  <- category (may be null)
//   chains    <- chains
//   tvl_usd   <- tvl
//   change_7d <- change_7d (may be null -> momentum factor 1.0)
//   mcap_usd  <- mcap (null for most pre-token protocols)
//   listed_at <- listedAt converted to YYYY-MM-DD (missing -> null, which
//                the model treats as unknown age, factor 0.85)
//   gecko_id  <- gecko_id
//   symbol    <- symbol, except DefiLlama's "-" placeholder for "no token"
//                is normalised to null
//
// Degradations, deliberately conservative:
//   - Entries with a parentProtocol are dropped: they are child deployments
//     (e.g. one version of a protocol) whose TVL is already counted in the
//     parent entry, so keeping both would double-count and could put the
//     same project on the board twice.
//   - Entries with no positive TVL are dropped; the model cannot value them.
//   - Nothing is invented: a missing field stays null and the model applies
//     its documented neutral factor.

import type { Snapshot, SnapshotProtocol } from './model.ts';

export const DEFILLAMA_PROTOCOLS_URL = 'https://api.llama.fi/protocols';

/** The subset of a DefiLlama /protocols entry this project reads. */
export interface DefiLlamaProtocol {
  slug?: unknown;
  name?: unknown;
  symbol?: unknown;
  category?: unknown;
  chains?: unknown;
  tvl?: unknown;
  change_7d?: unknown;
  mcap?: unknown;
  gecko_id?: unknown;
  listedAt?: unknown;
  parentProtocol?: unknown;
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function asString(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** Map one DefiLlama entry to the model shape, or null to skip the entry. */
export function mapProtocol(raw: DefiLlamaProtocol): SnapshotProtocol | null {
  const slug = asString(raw.slug);
  const name = asString(raw.name);
  const tvl = asNumber(raw.tvl);
  if (slug === null || name === null || tvl === null || tvl <= 0) return null;
  // Child deployment of a parent protocol: TVL already counted in the parent.
  if (asString(raw.parentProtocol) !== null) return null;

  const symbolRaw = asString(raw.symbol);
  const listedAt = asNumber(raw.listedAt);
  return {
    slug,
    name,
    category: asString(raw.category),
    chains: Array.isArray(raw.chains) ? raw.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: tvl,
    change_7d: asNumber(raw.change_7d),
    mcap_usd: asNumber(raw.mcap),
    listed_at:
      listedAt !== null && listedAt > 0 ? new Date(listedAt * 1000).toISOString().slice(0, 10) : null,
    gecko_id: asString(raw.gecko_id),
    // DefiLlama uses "-" as the symbol placeholder for tokenless protocols.
    symbol: symbolRaw === '-' ? null : symbolRaw,
  };
}

/** Turn a raw /protocols payload into a model Snapshot. */
export function snapshotFromDefiLlama(
  payload: unknown,
  options: { floorUsd?: number; asOf?: string } = {},
): Snapshot {
  if (!Array.isArray(payload)) {
    throw new Error('DefiLlama /protocols: expected a JSON array of protocols');
  }
  const protocols: SnapshotProtocol[] = [];
  for (const entry of payload) {
    const mapped = mapProtocol(entry as DefiLlamaProtocol);
    if (mapped !== null) protocols.push(mapped);
  }
  if (protocols.length === 0) {
    throw new Error('DefiLlama /protocols: no usable protocols in the response');
  }
  return {
    as_of: options.asOf ?? new Date().toISOString().slice(0, 10),
    source: 'DefiLlama API (api.llama.fi/protocols)',
    floor_usd: options.floorUsd ?? 1_000_000,
    protocols,
    watchlist: [],
  };
}

/**
 * Fetch the live protocol list and normalise it into a Snapshot.
 * `fetchImpl` is injectable for tests; defaults to the global fetch.
 */
export async function fetchSnapshot(
  options: { floorUsd?: number; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<Snapshot> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(DEFILLAMA_PROTOCOLS_URL, {
      headers: { accept: 'application/json', 'user-agent': 'token-launch-radar (+https://github.com/xunruixin/token-launch-radar)' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
    });
  } catch (err) {
    throw new Error(
      `could not reach ${DEFILLAMA_PROTOCOLS_URL} (${err instanceof Error ? err.message : String(err)}). ` +
        'Check your network connection, or run offline with --input <snapshot.json>.',
    );
  }
  if (!response.ok) {
    throw new Error(
      `DefiLlama API returned HTTP ${response.status} for ${DEFILLAMA_PROTOCOLS_URL}. ` +
        'Try again later, or run offline with --input <snapshot.json>.',
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('DefiLlama API response was not valid JSON. Try again later, or run offline with --input <snapshot.json>.');
  }
  return snapshotFromDefiLlama(payload, { floorUsd: options.floorUsd });
}
