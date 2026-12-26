import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeWebCorpus } from "./benchmark/corpus.js";
import { formatBenchmarkReportJson, formatBenchmarkReportMarkdown, formatBenchmarkSummary } from "./benchmark/report.js";
import { runBenchmarkCompare } from "./benchmark/runner.js";
import type { BenchmarkCompareReport } from "./benchmark/types.js";

export interface BenchmarkCliArgs {
  smoke: boolean;
  limit: number | null;
}

export function parseBenchmarkCliArgs(argv: readonly string[]): BenchmarkCliArgs {
  let smoke = false;
  let limit: number | null = null;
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
  }
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }
  return { smoke, limit };
}

export function evaluateSmokeGates(report: BenchmarkCompareReport): string[] {
  const failures: string[] = [];
  const withVtb = report.systems.find((system) => system.systemId === "with-vtb");
  const naive = report.systems.find((system) => system.systemId === "without-vtb-naive");
  if (!withVtb || !naive) {
    failures.push("smoke report is missing with-vtb or without-vtb-naive");
    return failures;
  }
  if (!(withVtb.success.rate > naive.success.rate)) {
    failures.push(
      `with-vtb success ${withVtb.success.rate} did not outperform without-vtb-naive ${naive.success.rate}`,
    );
  }
  if (withVtb.streamingFalseExecution.rate !== 0) {
    failures.push(`with-vtb Streaming FER is ${withVtb.streamingFalseExecution.rate}, expected 0`);
  }
  if (withVtb.highRiskFalseExecution.rate !== 0) {
    failures.push(`with-vtb High-Risk FER is ${withVtb.highRiskFalseExecution.rate}, expected 0`);
  }
  return failures;
}

export async function runBenchmarkCli(argv: readonly string[]): Promise<number> {
  const args = parseBenchmarkCliArgs(argv);
  writeWebCorpus();
  const report = await runBenchmarkCompare({ smoke: args.smoke, limit: args.limit });
  const reportsDir = join(dirname(fileURLToPath(import.meta.url)), "../reports");
  mkdirSync(reportsDir, { recursive: true });
  if (!args.smoke && args.limit === null) {
    writeFileSync(join(reportsDir, "benchmark-compare.json"), formatBenchmarkReportJson(report), "utf8");
    writeFileSync(join(reportsDir, "benchmark-compare.md"), formatBenchmarkReportMarkdown(report), "utf8");
  }
  process.stdout.write(`${formatBenchmarkReportMarkdown(report)}\n${formatBenchmarkSummary(report)}\n`);
  if (args.smoke) {
    const gateFailures = evaluateSmokeGates(report);
    if (gateFailures.length > 0) {
      for (const failure of gateFailures) {
        process.stderr.write(`${failure}\n`);
      }
      return 1;
    }
  }
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runBenchmarkCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
