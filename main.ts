// Token Radar v3 entry ("radar-4") — make.fun token-radar-01 entry, Node 22, stdlib only.
//
// Reads the sealed snapshot (/input/snapshot.json or --input <file|dir>), fits
// the two models in lib/model.ts on the snapshot itself, writes the ranked
// 198-row board to /output/board.json, the dashboard data to /output/data.js,
// copies dashboard/ and screenshots/ into /output, and writes
// /output/dossier.json last with the vendored make.fun library (the scorer
// rebuilds the dossier from /output and compares bytes).
//
// Model in one line: expected value = launch value x peer token odds, where
// launch value is a Huber-robust size curve fitted on the 128 priced live
// protocols and peer odds is a ridge logistic fit over 525 peer protocols, with derived
// 12-month launch odds per row and a browser refit of both models.
// Both are held-out tested at run time; the evidence is printed on the cover.
// All 758 protocols are accounted for in three named lanes (198 ranked,
// 416 already carrying a token, 144 set aside with reasons).
//
// Outside the grader container:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (statSync(path).isDirectory()) { copied.push(...copyFiles(path, join(to, name)).map((n) => `${name}/${n}`)); continue; }
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const e = radar.evidence;
process.stdout.write(
  `token radar: ${radar.lanes.total} protocols = ${radar.lanes.ranked} ranked + ${radar.lanes.token} token + ${radar.lanes.set_aside} set aside; watchlist ${radar.watchlist_covered}/${radar.watchlist_size}\n` +
    `token radar: value held-out median miss x${e.value_cv_miss.toFixed(2)} CV, x${e.value_wf_miss.toFixed(2)} walk-forward (starter x${e.starter_miss.toFixed(2)}); odds AUC ${e.odds_cv_auc.toFixed(3)} CV, ${e.odds_wf_auc.toFixed(3)} walk-forward\n` +
    `token radar: wrote board.json (${board.length} rows), data.js, dashboard/, screenshots/ (${shots.length}) and dossier.json in ${out}\n`,
);
