// Token launch radar v4: the hand-in program.
//
// Reads the sealed snapshot, builds the radar with lib/model.ts, and stages the hand-in:
// board.json for the gate, data.js for the page, the dashboard and its screenshots copied
// across, and dossier.json written last by the vendored make.fun library so the scorer's
// rebuild from the same output matches byte for byte.
//
//   node main.ts                          (grader: /input -> /output)
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|dir>
//
// Pure function of the snapshot and this repository: no clock, no network, no randomness.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));

const DOSSIER_CAPS = {
  text_max_bytes: 65_536,
  screenshots: { max: 4, max_bytes: 524_288 },
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
};

function flag(name: string, fallback: string): string {
  const argv = process.argv;
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  if (eq !== undefined) return eq.slice(name.length + 3);
  const at = argv.indexOf(`--${name}`);
  return at >= 0 && at + 1 < argv.length ? argv[at + 1]! : fallback;
}

function stop(message: string): never {
  process.stderr.write(`radar v4: ${message}\n`);
  process.exit(1);
}

function stageDirectory(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const staged: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    staged.push(name);
  }
  return staged;
}

const inputArg = flag('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) stop(`no snapshot at ${snapshotPath} - pass --input <snapshot.json|directory>`);
const outDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) stop(`the board fails the gate's own checks: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

const pageFiles = stageDirectory(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
const shots = stageDirectory(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) stop(`screenshots/ holds ${shots.length} images - the hand-in needs the board, a detail view and a filtered view`);

writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, DOSSIER_CAPS));

const m = radar.model;
process.stdout.write(
  `radar v4: ${radar.accounting.total} protocols = ${radar.accounting.ranked} ranked + ${radar.accounting.token_recorded} token recorded + ${radar.accounting.set_aside} set aside\n` +
    `radar v4: value model (${m.value_fitter}) on ${m.comps_used} comps, blind miss x${m.loo_median_x} leave-one-out, x${m.walk_forward_median_x} walk-forward; odds Brier ${m.odds_two_fold.brier}/${m.odds_walk_forward.brier} raw, ${m.odds_two_fold_cal.brier}/${m.odds_walk_forward_cal.brier} Platt-calibrated\n` +
    `radar v4: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length} images), dossier.json in ${outDir}\n`,
);
