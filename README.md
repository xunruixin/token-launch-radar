# token-launch-radar

**Which pre-token DeFi protocols would be worth the most if they launched a
token today — and what should you do about it before they do?**

token-launch-radar reads the full protocol list from the free
[DefiLlama API](https://api.llama.fi/protocols), finds the protocols that
record **no token** and are not wrapped, staked or bridged products of one
that already trades, ranks them by **implied launch value**, and publishes
the board as a static dashboard with a concrete farm plan for each
protocol. The board is regenerated daily by GitHub Actions.

**Live dashboard:** https://xunruixin.github.io/token-launch-radar/
*(goes live once GitHub Pages is enabled for the repository)*

[中文说明](README.zh-CN.md)

## How the value is derived

Every figure comes from DefiLlama's own data — no protocol name is ever
special-cased, and there is no hand-kept list:

```
implied_value_usd = TVL × peer multiple × momentum × track record × breadth
```

- **Peer multiple** — the median market-cap/TVL of live protocols in the
  same category, shrunk toward the global median when a category has few
  live peers: what the market already pays per $1 of TVL for this kind of
  protocol.
- **Momentum** — 7-day TVL change, clamped to −50%..+100%, weight 0.6.
  A protocol growing into a launch is worth more than one bleeding TVL.
- **Track record** — 0.70 for a brand-new protocol rising to 1.00 at
  3 years of running with no token (unknown age: 0.85).
- **Breadth** — 1 + 3% per extra chain, up to 5 extra chains.

Rank is implied value alone. A separate launch-readiness score (0–100)
is shown for display tiers only. Protocols whose token already trades
are kept in a separate peer set on the dashboard and never mixed into
the board.

### Filters and data handling

- A protocol counts as pre-token only when DefiLlama records no
  `gecko_id`, no market cap, and no symbol (DefiLlama's `"-"` placeholder
  counts as no symbol).
- Wrapped/staked/bridged products, liquid-staking and restaking
  products, CEX entries and versioned deployments (`Acme V3`) are
  excluded — they are products of tokens that already trade, not launch
  candidates of their own.
- Child deployments (`parentProtocol` set) are dropped so a project's
  TVL is not double-counted next to its parent entry.
- Only protocols above a TVL floor (default $1M, `--min-tvl`) reach the
  board; the board keeps the top 300 by implied value (`--limit`).
- Missing fields are never invented: a missing 7-day change means a
  neutral momentum factor, a missing listing date means the unknown-age
  track factor, and if there were no live peers at all the peer multiple
  would fall back to 1.0.

## Quick start

Requires Node.js 22.18+. Zero dependencies — nothing to install.

```sh
git clone https://github.com/xunruixin/token-launch-radar.git
cd token-launch-radar

# Live mode: fetch DefiLlama, build the site into out/
npm start
# then open out/index.html in a browser

# Offline mode: score a snapshot file instead (reproducible, no network)
node main.ts --input test/fixtures/snapshot.json --output out

# Data only (what the daily CI refresh commits)
node main.ts --data-only --output data

# Assemble the site from committed data (what GitHub Pages serves)
node main.ts --from-data data --output site
```

Options: `--output <dir>`, `--min-tvl <usd>`, `--limit <n>` (0 = all).
If the DefiLlama API is unreachable, live mode fails with a clear message
and points you at the offline `--input` mode; it never silently falls
back to stale data.

### Snapshot format

`--input` takes a JSON file with a `protocols` array. Each protocol:
`slug`, `name`, `category`, `chains`, `tvl_usd`, `change_7d`,
`mcap_usd`, `listed_at` (`YYYY-MM-DD`), `gecko_id`, `symbol` — nullable
where the data is unknown. Optional top-level fields: `as_of`, `source`,
`floor_usd`, `watchlist` (slugs to flag on the board). See
[`test/fixtures/snapshot.json`](test/fixtures/snapshot.json) for a small
hand-written example.

## Development

```sh
npm test   # unit tests for the model and the DefiLlama mapping
```

Layout:

- `main.ts` — entry program (live / snapshot / data-only / site modes)
- `lib/model.ts` — the valuation model, filters, farm plans, board checks
- `lib/defillama.ts` — live API client and field mapping
- `dashboard/` — the static page (board, detail view, filters)
- `data/` — the published board (`board.json`, `data.js`), refreshed
  daily by [`.github/workflows/refresh.yml`](.github/workflows/refresh.yml)
- `test/` — unit tests and the sample snapshot fixture

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## Data source and disclaimer

All protocol data comes from [DefiLlama](https://defillama.com)'s public
API. "Records no token" is a statement about DefiLlama's records, not
proof that no token exists, and implied values are this project's model
estimates — not predictions that a token will launch, and **not
financial advice**. Farm plans describe generic usage patterns and their
typical costs; always verify a protocol's official channels yourself
before putting money anywhere.

## License

[MIT](LICENSE) © 2026 xunruixin
