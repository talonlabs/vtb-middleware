import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeSpaStressCorpus } from "./spa-stress/corpus.js";
import {
  formatSpaStressReportJson,
  formatSpaStressReportMarkdown,
  formatSpaStressSummary,
} from "./spa-stress/report.js";
import { runSpaStressCompare } from "./spa-stress/runner.js";

export interface SpaStressCliArgs {
  smoke: boolean;
  limit: number | null;
  workers: number | null;
}

export function parseSpaStressCliArgs(argv: readonly string[]): SpaStressCliArgs {
  let smoke = false;
  let limit: number | null = null;
  let workers: number | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--smoke") {
      smoke = true;
      continue;
    }
    if (flag === "--limit" && value !== undefined) {
      limit = Number(value);
      i += 1;
    }
    if (flag === "--workers" && value !== undefined) {
      workers = Number(value);
      i += 1;
    }
  }
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }
  if (workers !== null && (!Number.isInteger(workers) || workers < 1)) {
    throw new Error("--workers must be a positive integer");
  }
  return { smoke, limit, workers };
}

export async function runSpaStressCli(argv: readonly string[]): Promise<number> {
  const args = parseSpaStressCliArgs(argv);
  writeSpaStressCorpus();
  const report = await runSpaStressCompare({
    smoke: args.smoke,
    limit: args.limit,
    workers: args.workers ?? undefined,
  });
  const reportsDir = join(dirname(fileURLToPath(import.meta.url)), "../reports");
  mkdirSync(reportsDir, { recursive: true });
  if (!args.smoke && args.limit === null) {
    writeFileSync(join(reportsDir, "spa-stress-compare.json"), formatSpaStressReportJson(report), "utf8");
    writeFileSync(join(reportsDir, "spa-stress-compare.md"), formatSpaStressReportMarkdown(report), "utf8");
  }
  process.stdout.write(`${formatSpaStressReportMarkdown(report)}\n${formatSpaStressSummary(report)}\n`);
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runSpaStressCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
