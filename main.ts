// Token Launch Radar — entrypoint (radar-4).
//
// Reads the sealed DefiLlama snapshot, fits every model from it, and
// writes the hand-in bundle: board.json for the grader, data.js for the
// dashboard, the dashboard itself, the screenshots, and dossier.json.

import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAll } from "./lib/model.ts";
import type { Snapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

const here = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { input: string; outDir: string } {
  let input = "/input/snapshot.json";
  let outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input" && argv[i + 1]) input = argv[++i];
    else if (argv[i] === "--output" && argv[i + 1]) outDir = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") {
      console.log("usage: node main.ts [--input snapshot.json] [--output dir]");
      process.exit(0);
    }
  }
  return { input, outDir };
}

function loadSnapshot(path: string): Snapshot {
  const parsed = JSON.parse(readFileSync(resolve(path), "utf8")) as Snapshot;
  if (!Array.isArray(parsed.protocols) || typeof parsed.as_of !== "string") {
    throw new Error(`snapshot at ${path} is missing protocols/as_of`);
  }
  return parsed;
}

function main(): void {
  const { input, outDir } = parseArgs(process.argv.slice(2));
  const snapshot = loadSnapshot(input);
  const { board, data } = buildAll(snapshot);

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "board.json"), JSON.stringify(board) + "\n");
  writeFileSync(
    join(outDir, "data.js"),
    "window.RADAR_DATA = " + JSON.stringify(data) + ";\n",
  );
  cpSync(join(here, "dashboard"), join(outDir, "dashboard"), { recursive: true });
  cpSync(join(here, "screenshots"), join(outDir, "screenshots"), { recursive: true });

  const dossierBytes = buildDossier(outDir, { text_max_bytes: 65536 });
  writeFileSync(join(outDir, "dossier.json"), dossierBytes);

  const rows = board.rows;
  const worth = rows.filter((r) => r.verdict === "Worth farming").length;
  const marginal = rows.filter((r) => r.verdict === "Marginal").length;
  const skip = rows.filter((r) => r.verdict === "Skip").length;
  console.log(
    `radar-4: ${rows.length} ranked rows (${worth} worth farming, ${marginal} marginal, ${skip} skip) -> ${outDir}`,
  );
}

main();
