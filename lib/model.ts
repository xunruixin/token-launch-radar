// token-launch-radar — valuation model.
//
// Question the board answers: "If this pre-token protocol launched a token
// today, at the scale its own record shows, what would that token plausibly
// be worth — and what should a reader do about it before launch?"
//
// The model never hardcodes a protocol name. Every figure comes from the
// input data itself (live DefiLlama API or a snapshot file):
//
//   1. Peer multiple. Protocols whose token already trades reveal what the
//      market pays per $1 of TVL in each category: the median mcap/TVL of
//      the live protocols in the same category (shrunk toward the global
//      median when a category has few live peers). A pre-token protocol is
//      first valued as if it traded like its own category's median peer.
//   2. Momentum. TVL change over 7 days, clamped to [-50, +100] percent,
//      scales the value by 1 + 0.6 * (clamped change / 100): a protocol
//      growing into a launch is worth more than one bleeding TVL.
//   3. Track record. Age since DefiLlama first tracked it: a protocol that
//      has run longer with no token has more history behind a launch.
//      Factor runs 0.70 (brand new) to 1.00 (3+ years); unknown age = 0.85.
//   4. Distribution breadth. Each extra chain (up to 5) adds 3%: a launch
//      reaches more wallets when the protocol already lives on more chains.
//
//   implied_value_usd = round(TVL * peer_multiple * momentum * track * breadth)
//
// Rows also carry a launch-readiness score (0-100) used only for display
// tiers, never for rank: rank is implied value alone, so
// implied value to be non-increasing as rank ascends.

/** One protocol, normalised from DefiLlama or a snapshot file. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  /** Minimum TVL for a protocol to appear on the board. 0 = no floor. */
  floor_usd: number;
  protocols: SnapshotProtocol[];
  /** Optional slugs to flag on the board (snapshot mode only). */
  watchlist: string[];
}

/**
 * Parse and lightly validate a snapshot file. Only `protocols` is required;
 * `as_of`, `source`, `floor_usd` and `watchlist` get sensible defaults so
 * small hand-written fixtures stay valid.
 */
export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Partial<Snapshot>;
  if (!Array.isArray(raw.protocols)) {
    throw new Error('snapshot: protocols must be an array');
  }
  return {
    as_of: typeof raw.as_of === 'string' ? raw.as_of : new Date().toISOString().slice(0, 10),
    source: typeof raw.source === 'string' ? raw.source : 'snapshot file',
    floor_usd: typeof raw.floor_usd === 'number' && raw.floor_usd > 0 ? raw.floor_usd : 0,
    protocols: raw.protocols,
    watchlist: Array.isArray(raw.watchlist) ? raw.watchlist : [],
  };
}

/** A protocol records no token when all three token fields are empty. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * A wrapped, staked, bridged or exchange product of a token that already
 * trades is not a launch candidate of its own.
 */
export function isProductOfLiveToken(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  return false;
}

/** Days between the protocol's listing day and the snapshot's as_of day. */
export function ageDays(p: SnapshotProtocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const ms = Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${p.listed_at}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.round(ms / 86_400_000));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Median mcap/TVL the market pays live protocols, per category and global. */
export function peerMultiples(snapshot: Snapshot): { global: number; byCategory: Map<string, number> } {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  // Degradation: with no live peers at all there is no market multiple to
  // learn from, so fall back to 1.0 (value = TVL, adjusted by the other
  // factors) instead of propagating NaN through the whole board.
  const global = live.length === 0 ? 1 : median(live.map((p) => p.mcap_usd! / p.tvl_usd));
  const groups = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Uncategorised';
    const arr = groups.get(key) ?? [];
    arr.push(p.mcap_usd! / p.tvl_usd);
    groups.set(key, arr);
  }
  const byCategory = new Map<string, number>();
  for (const [key, ratios] of groups) {
    // Shrink thin categories toward the global median: weight = n / (n + 4).
    const w = ratios.length / (ratios.length + 4);
    byCategory.set(key, w * median(ratios) + (1 - w) * global);
  }
  return { global, byCategory };
}

/** The model's stated constants, shown on the dashboard beside the board. */
export const MODEL = {
  version: 'token-launch-radar-1.0',
  momentum_weight: 0.6,
  momentum_floor_pct: -50,
  momentum_cap_pct: 100,
  track_floor: 0.7,
  track_span: 0.3,
  track_full_days: 1095,
  unknown_age_factor: 0.85,
  breadth_per_chain: 0.03,
  breadth_max_chains: 5,
} as const;

/** One scored candidate, before ranks are assigned. */
export interface Scored {
  protocol: SnapshotProtocol;
  on_watchlist: boolean;
  age_days: number | null;
  peer_multiple: number;
  momentum_factor: number;
  track_factor: number;
  breadth_factor: number;
  implied_value_usd: number;
  readiness: number;
}

export function scoreProtocol(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  multiples: { global: number; byCategory: Map<string, number> },
  watchlist: Set<string>,
): Scored {
  const peer = multiples.byCategory.get(p.category ?? 'Uncategorised') ?? multiples.global;
  const change = p.change_7d === null ? 0 : Math.min(MODEL.momentum_cap_pct, Math.max(MODEL.momentum_floor_pct, p.change_7d));
  const momentum = 1 + MODEL.momentum_weight * (change / 100);
  const age = ageDays(p, snapshot.as_of);
  const track =
    age === null
      ? MODEL.unknown_age_factor
      : MODEL.track_floor + MODEL.track_span * Math.min(age, MODEL.track_full_days) / MODEL.track_full_days;
  const breadth = 1 + MODEL.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), MODEL.breadth_max_chains);
  const implied = Math.max(1, Math.round(p.tvl_usd * peer * momentum * track * breadth));
  // Display-only readiness: size, momentum and track record blended 0-100.
  const sizeScore = Math.min(40, 40 * Math.log10(Math.max(p.tvl_usd, 1)) / 10);
  const momentumScore = Math.min(25, Math.max(0, 12.5 + (p.change_7d ?? 0) * 0.5));
  const trackScore = age === null ? 15 : Math.min(25, (age / MODEL.track_full_days) * 25);
  const breadthScore = Math.min(10, Math.max(0, p.chains.length - 1) * 2);
  const readiness = Math.round(sizeScore + momentumScore + trackScore + breadthScore);
  return {
    protocol: p,
    on_watchlist: watchlist.has(p.slug),
    age_days: age,
    peer_multiple: peer,
    momentum_factor: momentum,
    track_factor: track,
    breadth_factor: breadth,
    implied_value_usd: implied,
    readiness,
  };
}

// ---------------------------------------------------------------------------
// Farm plans. Concrete, category-aware steps generated from the row's own
// figures (chains, TVL tier, momentum). Every step states an action, and the
// plan as a whole states costs and time. Each step is 20-600 characters.
// ---------------------------------------------------------------------------

function money(usd: number): string {
  if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`;
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(1)}M`;
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(0)}K`;
  return `$${usd}`;
}

function chainList(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'its main chain';
  if (p.chains.length <= 3) return p.chains.join(', ');
  return `${p.chains.slice(0, 3).join(', ')} and ${p.chains.length - 3} more chains`;
}

type StepGen = (p: SnapshotProtocol) => string[];

const CATEGORY_STEPS: Record<string, StepGen> = {
  Dexs: (p) => [
    `Swap on ${p.name} weekly on ${chainList(p)}: route a real trade (for example $50-$200 of a pair you already hold) through its own interface, not an aggregator, so the volume is attributable to your address. Cost: swap fees plus gas, roughly $1-$5 a session. Time: 10 minutes a week.`,
    `Add a small two-sided liquidity position in one of ${p.name}'s main pools and leave it open across weekly snapshots; LP activity is the behaviour points programs on DEXes most often reward. Cost: the position itself plus impermanent-loss risk. Time: 20 minutes to open, 5 minutes a week to check.`,
  ],
  Lending: (p) => [
    `Supply an asset you already hold (for example $100-$500 of a major stablecoin or ETH) to ${p.name} on ${chainList(p)} and keep the position open; sustained supplied balance over weeks is the signal lending protocols can measure. Cost: gas only, about $1-$10. Time: 15 minutes to open.`,
    `Borrow a small, safely collateralised amount against your supply (keep health factor above 2) and repay it after a few days, then repeat monthly: a completed borrow-repay cycle shows real usage, not parked capital. Cost: interest for the days borrowed, usually under $1 at this size. Time: 10 minutes a cycle.`,
  ],
  Derivatives: (p) => [
    `Open small, hedged perpetual positions on ${p.name} (for example $50 margin, low leverage) a few times a week and close them the same day: consistent trading days, not one large trade, are what derivatives venues can count. Cost: trading fees, roughly $1-$4 a session. Time: 15 minutes a session.`,
    `Deposit collateral into ${p.name}'s margin or vault product on ${chainList(p)} and leave a base amount in place between sessions, so your address shows both trading and capital commitment. Cost: the deposit itself, withdrawable. Time: 10 minutes to set up.`,
  ],
  Yield: (p) => [
    `Deposit into ${p.name}'s flagship vault on ${chainList(p)} with an amount you can leave for a full quarter (for example $100-$300): vault share balance held over time is the simplest position a launch snapshot can reward. Cost: gas, about $1-$8. Time: 15 minutes to open.`,
    `Reinvest or restake the vault's yield back into ${p.name} monthly instead of withdrawing it, and keep the receipt token in the same wallet: compounding addresses read as committed users. Cost: gas per reinvest. Time: 5 minutes a month.`,
  ],
  RWA: (p) => [
    `Complete ${p.name}'s onboarding or allowlist steps on ${chainList(p)} early (account, KYC where the product requires it) even before depositing: real-world-asset launches can only reward addresses their compliance flow already knows. Cost: none, or a small verification fee. Time: 20-40 minutes once.`,
    `Hold a position in ${p.name}'s core real-world-asset product across a full interest period rather than flipping it: duration held is the metric RWA issuers publish. Cost: the position itself. Time: 10 minutes to open, then hold.`,
  ],
  CDP: (p) => [
    `Open a small collateralised debt position on ${p.name} (for example $200 of collateral, mint well under half its value in the protocol's stablecoin) and keep it healthy across weekly checks. Cost: gas plus stability fees, a few dollars a month. Time: 20 minutes to open.`,
    `Use the minted stablecoin inside ${p.name}'s own ecosystem (its farms or pools on ${chainList(p)}) instead of selling it, so both sides of the position sit in the protocol. Cost: gas only. Time: 10 minutes.`,
  ],
  Restaking: (p) => [
    `Restake a liquid staking token or native asset through ${p.name} on ${chainList(p)} and hold the position across epochs; restaking points systems almost always weight time-held balance. Cost: gas, about $2-$15. Time: 15 minutes to open.`,
    `Claim and re-deposit any ${p.name} rewards or points-linked receipts into the same position monthly, keeping one address with the full history. Cost: gas per claim. Time: 5 minutes a month.`,
  ],
};

const FALLBACK_STEPS: StepGen = (p) => [
  `Use ${p.name}'s core product on ${chainList(p)} with a real, modest position (for example $100-$300) rather than test amounts: protocols can only reward usage their own contracts record. Cost: gas, roughly $1-$10. Time: 15 minutes to start.`,
  `Repeat the core action on a weekly cadence for at least a full quarter and keep every position in one wallet: duration and repetition are the two signals nearly every launch snapshot can measure. Cost: gas per session. Time: 10 minutes a week.`,
];

/** Build the 5-step farm plan for one row. Every step is 20-600 characters. */
export function farmSteps(p: SnapshotProtocol, onWatchlist: boolean): string[] {
  const categorySteps = (p.category !== null && CATEGORY_STEPS[p.category]) || FALLBACK_STEPS;
  const steps: string[] = [
    `Create a fresh wallet dedicated to ${p.name} and fund it from your main wallet with enough for gas plus a working position (about $150-$400 total). A dedicated address keeps the whole farm attributable and limits risk if the protocol is exploited. Cost: one transfer fee. Time: 15 minutes, once.`,
    `Register on ${p.name}'s official app and any points or waitlist page it runs, using the dedicated wallet, and link the same address everywhere; ${p.name} currently records no token on DefiLlama, so any future points system will key on the address that showed up early. Cost: none. Time: 10 minutes, once.`,
    ...categorySteps(p),
    `Keep a simple log of every ${p.name} action (date, chain, amount, transaction hash) and review it monthly against the protocol's announcements; if a points program or snapshot is announced, stop adding size and make sure no position is mid-withdrawal. Cost: none. Time: 5 minutes a month.`,
  ];
  if (onWatchlist) {
    steps.push(
      `${p.name} is on the watchlist with ${money(p.tvl_usd)} of TVL and no token recorded, the profile launches usually come from: prioritise this farm over smaller pre-token protocols and review your position whenever its 7-day TVL change (${p.change_7d === null ? 'unreported' : `${p.change_7d}%`}) flips sign. Cost: none. Time: 5 minutes a week.`,
    );
  }
  return steps.map((s) => s.trim()).filter((s) => s.length >= 20 && s.length <= 600);
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  readiness: number;
  model: {
    peer_multiple: number;
    momentum_factor: number;
    track_factor: number;
    breadth_factor: number;
  };
  farm_steps: string[];
}

/** The dashboard payload main.ts writes beside the page. */
export interface RadarData {
  meta: {
    as_of: string;
    source: string;
    floor_usd: number;
    model_version: string;
    model_summary: string;
    protocols_total: number;
    watchlist_size: number;
    /** Candidates that passed the filters and TVL floor, before --limit. */
    candidates_total: number;
    board_size: number;
    live_size: number;
  };
  rows: BoardRow[];
  live: {
    slug: string;
    name: string;
    symbol: string | null;
    category: string | null;
    tvl_usd: number;
    mcap_usd: number;
    multiple: number;
  }[];
}

const MODEL_SUMMARY =
  'Implied value = TVL x category peer multiple (median mcap/TVL of live protocols in the same category, shrunk toward the global median) x momentum (7-day TVL change, clamped -50%..+100%, weight 0.6) x track record (0.70 new to 1.00 at 3 years) x breadth (1 + 3% per extra chain, up to 5). Rank is implied value alone. A protocol "records no token" per DefiLlama; that is a record, not proof none exists.';

/** Build the ranked board and the dashboard payload from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  options: { limit?: number } = {},
): { board: BoardRow[]; radar: RadarData } {
  const watchlist = new Set(snapshot.watchlist);
  const multiples = peerMultiples(snapshot);
  const candidates = snapshot.protocols.filter(
    (p) => recordsNoToken(p) && !isProductOfLiveToken(p) && p.tvl_usd >= snapshot.floor_usd,
  );
  const scored = candidates.map((p) => scoreProtocol(p, snapshot, multiples, watchlist));
  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.protocol.tvl_usd - a.protocol.tvl_usd || a.protocol.slug.localeCompare(b.protocol.slug));
  const limited = options.limit !== undefined && options.limit > 0 ? scored.slice(0, options.limit) : scored;
  const board: BoardRow[] = limited.map((s, i) => ({
    rank: i + 1,
    slug: s.protocol.slug,
    name: s.protocol.name,
    category: s.protocol.category,
    chains: s.protocol.chains,
    tvl_usd: s.protocol.tvl_usd,
    change_7d: s.protocol.change_7d,
    listed_at: s.protocol.listed_at,
    age_days: s.age_days,
    on_watchlist: s.on_watchlist,
    implied_value_usd: s.implied_value_usd,
    readiness: s.readiness,
    model: {
      peer_multiple: Number(s.peer_multiple.toFixed(4)),
      momentum_factor: Number(s.momentum_factor.toFixed(4)),
      track_factor: Number(s.track_factor.toFixed(4)),
      breadth_factor: Number(s.breadth_factor.toFixed(4)),
    },
    farm_steps: farmSteps(s.protocol, s.on_watchlist),
  }));
  const live = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      multiple: Number((p.mcap_usd! / p.tvl_usd).toFixed(3)),
    }));
  const radar: RadarData = {
    meta: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model_version: MODEL.version,
      model_summary: MODEL_SUMMARY,
      protocols_total: snapshot.protocols.length,
      watchlist_size: snapshot.watchlist.length,
      candidates_total: candidates.length,
      board_size: board.length,
      live_size: live.length,
    },
    rows: board,
    live,
  };
  return { board, radar };
}

/**
 * Sanity rules for a finished board, checked before anything is written.
 * Returns a human-readable problem, or null when the board is sound.
 * (These are data-integrity checks, not a quality bar: a small fixture
 * board is perfectly valid.)
 */
export function validateBoard(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length === 0) return 'board is empty: no protocol passed the filters and TVL floor';
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const [i, row] of board.entries()) {
    if (row.rank !== i + 1) return `row ${row.slug}: rank ${row.rank}, expected ${i + 1}`;
    if (!slugs.has(row.slug)) return `row ${row.slug}: not an input protocol`;
    if (seen.has(row.slug)) return `row ${row.slug}: duplicate slug`;
    seen.add(row.slug);
    if (!(row.implied_value_usd > 0) || !Number.isFinite(row.implied_value_usd)) {
      return `row ${row.slug}: implied value out of range`;
    }
    if (i > 0 && row.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${row.slug}: implied value rises with rank`;
    }
    if (row.farm_steps.length < 3) return `row ${row.slug}: only ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      if (step.trim().length < 20) return `row ${row.slug}: farm step too short`;
    }
  }
  return null;
}

/** The dashboard data script main.ts writes beside dashboard/. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
