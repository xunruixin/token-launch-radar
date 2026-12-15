// token-launch-radar — entry program (Node 22.18+, standard library only).
//
// Modes:
//   node main.ts                              live: fetch DefiLlama, build site into out/
//   node main.ts --input snapshot.json        offline: score a snapshot file instead
//   node main.ts --data-only --output data    write only board.json + data.js
//                                             (what the daily refresh workflow commits)
//   node main.ts --from-data data --output site
//                                             assemble the static site from committed
//                                             data files, no network (GitHub Pages)
//
// Options:
//   --output <dir>    output directory (default: out)
//   --min-tvl <usd>   TVL floor for the board in live mode (default: 1000000)
//   --limit <n>       keep only the top n rows (default: 300; 0 = all)
//
// The site output is self-contained: index.html + app.js + app.css + data.js
// + board.json. Open out/index.html in a browser, or serve the directory.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSnapshot } from './lib/defillama.ts';
import { buildRadar, dataScript, parseSnapshot, validateBoard } from './lib/model.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

function arg(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? undefined : eq.slice(name.length + 3);
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function numberArg(name: string, fallback: number): number {
  const raw = arg(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    process.stderr.write(`token-launch-radar: --${name} expects a non-negative number, got "${raw}"\n`);
    process.exit(2);
  }
  return value;
}

const out = arg('output') ?? 'out';
mkdirSync(out, { recursive: true });

/** Copy the dashboard into the output root, pointing it at ./data.js. */
function writeSite(dataJs: string, boardJson: string): void {
  const indexHtml = readFileSync(join(here, 'dashboard', 'index.html'), 'utf8').replace(
    'src="../data.js"',
    'src="data.js"',
  );
  writeFileSync(join(out, 'index.html'), indexHtml);
  copyFileSync(join(here, 'dashboard', 'app.js'), join(out, 'app.js'));
  copyFileSync(join(here, 'dashboard', 'app.css'), join(out, 'app.css'));
  writeFileSync(join(out, 'data.js'), dataJs);
  writeFileSync(join(out, 'board.json'), boardJson);
}

const fromData = arg('from-data');
if (fromData !== undefined) {
  const dataJsPath = join(fromData, 'data.js');
  const boardJsonPath = join(fromData, 'board.json');
  if (!existsSync(dataJsPath) || !existsSync(boardJsonPath)) {
    process.stderr.write(
      `token-launch-radar: ${fromData}/ must contain data.js and board.json ` +
        '(generate them with: node main.ts --data-only --output ' +
        `${fromData})\n`,
    );
    process.exit(2);
  }
  writeSite(readFileSync(dataJsPath, 'utf8'), readFileSync(boardJsonPath, 'utf8'));
  process.stdout.write(`token-launch-radar: assembled static site in ${out}/ from ${fromData}/\n`);
  process.exit(0);
}

const input = arg('input');
let snapshot;
if (input !== undefined) {
  if (!existsSync(input)) {
    process.stderr.write(`token-launch-radar: no snapshot file at ${input}\n`);
    process.exit(2);
  }
  snapshot = parseSnapshot(readFileSync(input, 'utf8'));
  const minTvl = arg('min-tvl');
  if (minTvl !== undefined) snapshot.floor_usd = numberArg('min-tvl', snapshot.floor_usd);
} else {
  try {
    snapshot = await fetchSnapshot({ floorUsd: numberArg('min-tvl', 1_000_000) });
  } catch (err) {
    process.stderr.write(`token-launch-radar: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

const limit = numberArg('limit', 300);
const { board, radar } = buildRadar(snapshot, { limit: limit === 0 ? undefined : limit });
const issue = validateBoard(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token-launch-radar: refusing to write an unsound board: ${issue}\n`);
  process.exit(1);
}

const boardJson = `${JSON.stringify({ meta: radar.meta, rows: board }, null, 2)}\n`;
const dataJs = dataScript(radar);

if (flag('data-only')) {
  writeFileSync(join(out, 'board.json'), boardJson);
  writeFileSync(join(out, 'data.js'), dataJs);
} else {
  writeSite(dataJs, boardJson);
}

process.stdout.write(
  `token-launch-radar: ${snapshot.protocols.length} protocols from ${snapshot.source} (as of ${snapshot.as_of}), ` +
    `${radar.meta.candidates_total} launch candidates above the $${snapshot.floor_usd.toLocaleString('en-US')} TVL floor, ` +
    `${board.length} rows on the board\n` +
    `token-launch-radar: wrote ${flag('data-only') ? 'board.json and data.js' : 'static site'} to ${out}/\n`,
);
