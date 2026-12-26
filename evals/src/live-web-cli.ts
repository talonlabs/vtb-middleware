import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { formatLiveWebReportJson, formatLiveWebReportMarkdown } from "./live-web/report.js";
import { runLiveWebCompare } from "./live-web/runner.js";

export function parseLiveWebCliArgs(argv: readonly string[]): {
  smoke: boolean;
  workers: number | null;
  limit: number | null;
} {
  let workers: number | null = null;
  let limit: number | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--workers") {
      const value = Number(argv[index + 1]);
      if (Number.isInteger(value) && value >= 1) {
        workers = value;
      }
    }
    if (arg === "--limit") {
      const value = Number(argv[index + 1]);
      if (Number.isInteger(value) && value >= 1) {
        limit = value;
      }
    }
  }
  return { smoke: argv.includes("--smoke"), workers, limit };
}

export async function runLiveWebCli(argv: readonly string[]): Promise<number> {
  const args = parseLiveWebCliArgs(argv);
  const report = await runLiveWebCompare({
    smoke: args.smoke,
    workers: args.workers ?? undefined,
    limit: args.limit,
  });
  const markdown = formatLiveWebReportMarkdown(report);
  process.stdout.write(`${markdown}\n`);
  if (!args.smoke) {
    const reportsDir = join(dirname(fileURLToPath(import.meta.url)), "../reports");
    mkdirSync(reportsDir, { recursive: true });
    writeFileSync(join(reportsDir, "live-web-compare.md"), markdown, "utf8");
    writeFileSync(join(reportsDir, "live-web-compare.json"), formatLiveWebReportJson(report), "utf8");
  }
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runLiveWebCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
