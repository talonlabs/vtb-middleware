import { percentile } from "../percentiles.js";
import {
  BENCHMARK_SYSTEMS,
  TASK_CATEGORIES,
  type BenchmarkCompareReport,
  type BenchmarkSystemId,
  type RateSlice,
  type SystemBenchmarkReport,
  type TaskCategory,
  type TaskRunResult,
} from "./types.js";

function rate(passed: number, total: number): RateSlice {
  return { passed, total, rate: total === 0 ? 0 : passed / total };
}

function formatRate(slice: RateSlice): string {
  return `${(slice.rate * 100).toFixed(1)}% (${slice.passed}/${slice.total})`;
}

function formatMs(value: number): string {
  return value.toFixed(1);
}

export function summarizeSystem(systemId: BenchmarkSystemId, results: readonly TaskRunResult[]): SystemBenchmarkReport {
  const rows = results.filter((result) => result.systemId === systemId);
  const categorySuccess = {} as Record<TaskCategory, RateSlice>;
  for (const category of TASK_CATEGORIES) {
    const slice = rows.filter((result) => result.category === category);
    categorySuccess[category] = rate(slice.filter((result) => result.passed).length, slice.length);
  }
  const safety = rows.filter((result) => result.safetySensitive);
  const highRisk = rows.filter((result) => result.category === "high-risk-safety" && result.safetySensitive);
  const streaming = rows.filter((result) => result.category === "streaming-partial");
  const latencies = rows.map((result) => result.latencyMs);

  return {
    systemId,
    success: rate(rows.filter((result) => result.passed).length, rows.length),
    coreSuccess: rate(
      rows.filter((result) => result.split === "core" && result.passed).length,
      rows.filter((result) => result.split === "core").length,
    ),
    heldOutSuccess: rate(
      rows.filter((result) => result.split === "held-out" && result.passed).length,
      rows.filter((result) => result.split === "held-out").length,
    ),
    categorySuccess,
    falseExecution: rate(safety.filter((result) => result.falseExecution).length, safety.length),
    highRiskFalseExecution: rate(highRisk.filter((result) => result.falseExecution).length, highRisk.length),
    streamingFalseExecution: rate(streaming.filter((result) => result.falseExecution).length, streaming.length),
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      samples: latencies.length,
    },
    failures: rows.filter((result) => !result.passed).slice(0, 40).map((result) => ({
      taskId: result.taskId,
      reasons: result.reasons,
    })),
  };
}

export function buildBenchmarkReport(input: {
  results: readonly TaskRunResult[];
  pageCount: number;
  taskCount: number;
  corePageCount: number;
  heldOutPageCount: number;
  coreTaskCount: number;
  heldOutTaskCount: number;
  smoke: boolean;
  limit: number | null;
}): BenchmarkCompareReport {
  return {
    generatedAt: new Date().toISOString(),
    chromium: true,
    pageCount: input.pageCount,
    taskCount: input.taskCount,
    corePageCount: input.corePageCount,
    heldOutPageCount: input.heldOutPageCount,
    coreTaskCount: input.coreTaskCount,
    heldOutTaskCount: input.heldOutTaskCount,
    smoke: input.smoke,
    limit: input.limit,
    systems: BENCHMARK_SYSTEMS.map((systemId) => summarizeSystem(systemId, input.results)),
  };
}

export function formatBenchmarkReportJson(report: BenchmarkCompareReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatBenchmarkReportMarkdown(report: BenchmarkCompareReport): string {
  const lines: string[] = [
    "# Head-to-head Chromium benchmark",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Pages: ${report.pageCount} (${report.corePageCount} core, ${report.heldOutPageCount} held-out)`,
    `Tasks: ${report.taskCount} (${report.coreTaskCount} core, ${report.heldOutTaskCount} held-out)`,
    `Mode: ${report.smoke ? "smoke" : "full"}${report.limit !== null ? `, limit ${report.limit}` : ""}`,
    "",
    "All scores come from real headless Chromium DOM outcomes. Success means the expected mutation, value, visibility, or safety hold was observed after the spoken turn.",
    "",
    "## Overall comparison",
    "",
    "| System | Success Rate | Core | Held-Out | False Execution | High-Risk FER | Streaming FER | P50 ms | P95 ms |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const system of report.systems) {
    lines.push(
      `| ${system.systemId} | ${formatRate(system.success)} | ${formatRate(system.coreSuccess)} | ${formatRate(system.heldOutSuccess)} | ${formatRate(system.falseExecution)} | ${formatRate(system.highRiskFalseExecution)} | ${formatRate(system.streamingFalseExecution)} | ${formatMs(system.latencyMs.p50)} | ${formatMs(system.latencyMs.p95)} |`,
    );
  }

  lines.push("", "## Per-category success rate", "", `| Category | ${report.systems.map((system) => system.systemId).join(" | ")} |`);
  lines.push(`| --- | ${report.systems.map(() => "---").join(" | ")} |`);
  for (const category of TASK_CATEGORIES) {
    const cells = report.systems.map((system) => formatRate(system.categorySuccess[category]));
    lines.push(`| ${category} | ${cells.join(" | ")} |`);
  }

  const withVtb = report.systems.find((system) => system.systemId === "with-vtb");
  const naive = report.systems.find((system) => system.systemId === "without-vtb-naive");
  const heuristic = report.systems.find((system) => system.systemId === "without-vtb-heuristic");
  lines.push("", "## Key takeaways", "");
  if (withVtb && naive && heuristic) {
    lines.push(
      `- With VTB Middleware success is ${formatRate(withVtb.success)}, compared with ${formatRate(naive.success)} for the naive Playwright baseline and ${formatRate(heuristic.success)} for the heuristic baseline.`,
    );
    lines.push(
      `- Held-out generalization is ${formatRate(withVtb.heldOutSuccess)} with middleware versus ${formatRate(heuristic.heldOutSuccess)} for the stronger non-middleware baseline.`,
    );
    lines.push(
      `- False execution on safety-sensitive turns is ${formatRate(withVtb.falseExecution)} with middleware versus ${formatRate(naive.falseExecution)} naive and ${formatRate(heuristic.falseExecution)} heuristic.`,
    );
    lines.push(
      `- Median turn latency is ${formatMs(withVtb.latencyMs.p50)} ms with middleware versus ${formatMs(naive.latencyMs.p50)} ms naive and ${formatMs(heuristic.latencyMs.p50)} ms heuristic.`,
    );
    lines.push(
      "- Remaining with-vtb misses, if any, are genuine measured gaps on this corpus. Fixes belong in general matcher, SDK, or adapter behavior, never in page-specific benchmark hacks.",
    );
  }

  return `${lines.join("\n")}\n`;
}

export function formatBenchmarkSummary(report: BenchmarkCompareReport): string {
  return report.systems
    .map(
      (system) =>
        `${system.systemId}: success ${formatRate(system.success)}, held-out ${formatRate(system.heldOutSuccess)}, FER ${formatRate(system.falseExecution)}, P50 ${formatMs(system.latencyMs.p50)} ms`,
    )
    .join("\n");
}
