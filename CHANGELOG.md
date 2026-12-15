# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-14

First public release as a standalone open-source project.

### Added

- Live data mode: fetch the full protocol list from the free DefiLlama API
  (`api.llama.fi/protocols`, no key required) and rank pre-token protocols
  by implied launch value. `--input <snapshot.json>` keeps the original
  offline snapshot mode for reproducible runs and tests.
- Valuation model: `implied value = TVL × peer multiple × momentum ×
  track record × breadth`, where the peer multiple is the median
  market-cap/TVL of live protocols in the same category, shrunk toward
  the global median. Wrapped, staked, bridged and exchange products of
  tokens that already trade are filtered out.
- Static dashboard (board, per-protocol detail view, category/chain
  filters, search, sorting) with a generated farm plan per protocol.
- Daily GitHub Actions refresh that regenerates and commits the board
  data, plus GitHub Pages deployment of the dashboard.
- Unit tests for the model and the DefiLlama mapping (Node's built-in
  test runner, zero dependencies) and CI on push/PR.
