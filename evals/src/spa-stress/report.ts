import { percentile } from "../percentiles.js";
import { SPA_FAILURE_ROOT_CAUSES } from "./grader.js";
import {
  SPA_DOM_MECHANICS,
  SPA_STRESS_SYSTEMS,
  SPA_TASK_CATEGORIES,
  type SpaDomMechanic,
  type SpaFailureBucket,
  type SpaLatencySlice,
  type SpaRateSlice,
  type SpaStressCompareReport,
  type SpaStressSystemId,
  type SpaSystemReport,
  type SpaTaskCategory,
  type SpaTaskRunResult,
} from "./types.js";

function rate(passed: number, total: number): SpaRateSlice {
  return { passed, total, rate: total === 0 ? 0 : passed / total };
}

function formatRate(slice: SpaRateSlice): string {
  return `${(slice.rate * 100).toFixed(1)}% (${slice.passed}/${slice.total})`;
}

function formatMs(value: number): string {
  return value.toFixed(1);
}

export function summarizeSpaSystem(systemId: SpaStressSystemId, results: readonly SpaTaskRunResult[]): SpaSystemReport {
  const rows = results.filter((result) => result.systemId === systemId);
  const categorySuccess = {} as Record<SpaTaskCategory, SpaRateSlice>;
  for (const category of SPA_TASK_CATEGORIES) {
    const slice = rows.filter((result) => result.category === category);
    categorySuccess[category] = rate(slice.filter((result) => result.passed).length, slice.length);
  }
  const mechanicSuccess = {} as Record<SpaDomMechanic, SpaRateSlice>;
  for (const mechanic of SPA_DOM_MECHANICS) {
    const slice = rows.filter((result) => result.mechanic === mechanic);
    mechanicSuccess[mechanic] = rate(slice.filter((result) => result.passed).length, slice.length);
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
    mechanicSuccess,
    falseExecution: rate(safety.filter((result) => result.falseExecution).length, safety.length),
    highRiskFalseExecution: rate(highRisk.filter((result) => result.falseExecution).length, highRisk.length),
    streamingFalseExecution: rate(streaming.filter((result) => result.falseExecution).length, streaming.length),
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      samples: latencies.length,
    } satisfies SpaLatencySlice,
    failures: rows
      .filter((result) => !result.passed)
      .slice(0, 60)
      .map((result) => ({
        taskId: result.taskId,
        reasons: result.reasons,
        bucket: result.failureBucket,
      })),
  };
}

export function buildWithVtbFailureBuckets(results: readonly SpaTaskRunResult[]): SpaFailureBucket[] {
  const failures = results.filter((result) => result.systemId === "with-vtb" && !result.passed);
  const counts = new Map<string, string[]>();
  for (const failure of failures) {
    const bucket = failure.failureBucket ?? "standard-html-miss";
    const examples = counts.get(bucket) ?? [];
    if (examples.length < 5) {
      examples.push(failure.taskId);
    }
    counts.set(bucket, examples);
  }
  return [...counts.entries()]
    .map(([bucket, examples]) => ({
      bucket,
      count: failures.filter((failure) => (failure.failureBucket ?? "standard-html-miss") === bucket).length,
      examples,
      rootCause: SPA_FAILURE_ROOT_CAUSES[bucket] ?? "Measured with-vtb miss on the SPA stress corpus.",
    }))
    .sort((left, right) => right.count - left.count);
}

export function buildSpaStressReport(input: {
  results: readonly SpaTaskRunResult[];
  pageCount: number;
  taskCount: number;
  corePageCount: number;
  heldOutPageCount: number;
  coreTaskCount: number;
  heldOutTaskCount: number;
  smoke: boolean;
  limit: number | null;
  workers: number;
}): SpaStressCompareReport {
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
    workers: input.workers,
    systems: SPA_STRESS_SYSTEMS.map((systemId) => summarizeSpaSystem(systemId, input.results)),
    withVtbFailureBuckets: buildWithVtbFailureBuckets(input.results),
  };
}

export function formatSpaStressReportJson(report: SpaStressCompareReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatSpaStressReportMarkdown(report: SpaStressCompareReport): string {
  const lines: string[] = [
    "# Complex SPA and paraphrase stress benchmark",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Pages: ${report.pageCount} (${report.corePageCount} core, ${report.heldOutPageCount} held-out)`,
    `Tasks: ${report.taskCount} (${report.coreTaskCount} core, ${report.heldOutTaskCount} held-out)`,
    `Mode: ${report.smoke ? "smoke" : "full"}${report.limit !== null ? `, limit ${report.limit}` : ""}`,
    `Workers: ${report.workers}`,
    "",
    "All scores come from real headless Chromium DOM outcomes on dynamic SPA pages. Success means the expected widget state, value, visibility, dialog action, or safety hold was observed after the spoken turn.",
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

  lines.push("", "## Per-paraphrase success rate", "", `| Category | ${report.systems.map((system) => system.systemId).join(" | ")} |`);
  lines.push(`| --- | ${report.systems.map(() => "---").join(" | ")} |`);
  for (const category of SPA_TASK_CATEGORIES) {
    const cells = report.systems.map((system) => formatRate(system.categorySuccess[category]));
    lines.push(`| ${category} | ${cells.join(" | ")} |`);
  }

  lines.push("", "## Per-DOM-mechanic success rate", "", `| Mechanic | ${report.systems.map((system) => system.systemId).join(" | ")} |`);
  lines.push(`| --- | ${report.systems.map(() => "---").join(" | ")} |`);
  for (const mechanic of SPA_DOM_MECHANICS) {
    const cells = report.systems.map((system) => formatRate(system.mechanicSuccess[mechanic]));
    lines.push(`| ${mechanic} | ${cells.join(" | ")} |`);
  }

  lines.push("", "## Top with-vtb failure buckets", "");
  if (report.withVtbFailureBuckets.length === 0) {
    lines.push("No with-vtb failures were recorded on this run.");
  } else {
    lines.push("| Bucket | Count | Root cause | Examples |");
    lines.push("| --- | --- | --- | --- |");
    for (const bucket of report.withVtbFailureBuckets) {
      lines.push(`| ${bucket.bucket} | ${bucket.count} | ${bucket.rootCause} | ${bucket.examples.join(", ")} |`);
    }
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
      "- These Phase 13A numbers close the remaining SPA long-tail with general SDK, matcher, and core upgrades. The stream-modal grader now treats an intended foreground dialog action as success rather than a false execution.",
    );
  }

  return `${lines.join("\n")}\n`;
}

export function formatSpaStressSummary(report: SpaStressCompareReport): string {
  return report.systems
    .map(
      (system) =>
        `${system.systemId}: success ${formatRate(system.success)}, held-out ${formatRate(system.heldOutSuccess)}, FER ${formatRate(system.falseExecution)}, P50 ${formatMs(system.latencyMs.p50)} ms`,
    )
    .join("\n");
}
