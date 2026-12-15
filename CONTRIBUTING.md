# Contributing

Thanks for your interest in token-launch-radar.

## Development setup

You need Node.js 22.18 or newer. There are no dependencies to install.

```sh
git clone https://github.com/xunruixin/token-launch-radar.git
cd token-launch-radar
npm test          # unit tests (Node's built-in test runner)
npm start         # fetch live DefiLlama data and build the site into out/
```

Open `out/index.html` in a browser to see the dashboard. For offline
work, score the sample snapshot instead:

```sh
node main.ts --input test/fixtures/snapshot.json --output out
```

## Ground rules

- **Zero dependencies.** The project runs on the Node standard library
  only; please keep it that way.
- **No invented data.** Every number on the board must come from
  DefiLlama (live API or a snapshot file). Missing fields stay missing
  and use the model's documented neutral factors — never fill them in
  with guesses.
- **Model changes need tests.** If you change a factor, a filter or a
  constant in `lib/model.ts`, update or add tests in `test/` and note
  the change in `CHANGELOG.md`.
- **Data files are generated.** `data/board.json` and `data/data.js`
  are refreshed daily by CI; don't hand-edit them in a PR.

## Pull requests

1. Fork, branch, make your change.
2. Run `npm test` and make sure it passes.
3. Describe what changed and why. For model changes, show the effect on
   the board (which protocols move, and whether that is intended).

Bug reports and feature ideas are welcome via GitHub Issues — the
templates will ask for the details that help most.
