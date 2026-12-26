import { percentile } from "../percentiles.js";
import { LIVE_FAILURE_ROOT_CAUSES } from "./grader.js";
import {
  LIVE_WEB_CATEGORIES,
  LIVE_WEB_DOMAIN_GROUPS,
  LIVE_WEB_SYSTEMS,
  type LiveWebCategory,
  type LiveWebCompareReport,
  type LiveWebDomainGroup,
  type LiveWebFailureBucket,
  type LiveWebRate,
  type LiveWebSiteStatus,
  type LiveWebSystemId,
  type LiveWebSystemReport,
  type LiveWebTaskResult,
} from "./types.js";

function rate(passed: number, total: number): LiveWebRate {
  return { passed, total, rate: total === 0 ? 0 : passed / total };
}

function formatRate(slice: LiveWebRate): string {
  return `${(slice.rate * 100).toFixed(1)}% (${slice.passed}/${slice.total})`;
}

function formatMs(value: number): string {
  return value.toFixed(1);
}

/** Escape CJK so committed reports stay language-policy clean. */
export function escapeCjk(text: string): string {
  return text.replace(/[\u3400-\u9FFF\uF900-\uFAFF]/g, (char) => {
    const code = char.codePointAt(0);
    if (code == null) {
      return char;
    }
    return `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

function sanitizeReport(report: LiveWebCompareReport): LiveWebCompareReport {
  return {
    ...report,
    sites: report.sites.map((site) => ({
      ...site,
      error: site.error ? escapeCjk(site.error) : site.error,
    })),
    systems: report.systems.map((system) => ({
      ...system,
      failures: system.failures.map((failure) => ({
        ...failure,
        reasons: failure.reasons.map(escapeCjk),
      })),
    })),
    withVtbFailureBuckets: report.withVtbFailureBuckets.map((bucket) => ({
      ...bucket,
      rootCause: escapeCjk(bucket.rootCause),
      examples: bucket.examples.map(escapeCjk),
    })),
  };
}

export function summarizeLiveSystem(
  systemId: LiveWebSystemId,
  results: readonly LiveWebTaskResult[],
  siteIds: readonly string[],
): LiveWebSystemReport {
  const rows = results.filter((result) => result.systemId === systemId && !result.skipped);
  const siteSuccess: Record<string, LiveWebRate> = {};
  for (const siteId of siteIds) {
    const slice = rows.filter((result) => result.siteId === siteId);
    siteSuccess[siteId] = rate(slice.filter((result) => result.passed).length, slice.length);
  }
  const domainSuccess = {} as Record<LiveWebDomainGroup, LiveWebRate>;
  for (const domain of LIVE_WEB_DOMAIN_GROUPS) {
    const slice = rows.filter((result) => result.domainGroup === domain);
    domainSuccess[domain] = rate(slice.filter((result) => result.passed).length, slice.length);
  }
  const categorySuccess = {} as Record<LiveWebCategory, LiveWebRate>;
  for (const category of LIVE_WEB_CATEGORIES) {
    const slice = rows.filter((result) => result.category === category);
    categorySuccess[category] = rate(slice.filter((result) => result.passed).length, slice.length);
  }
  const safety = rows.filter((result) => result.safetySensitive);
  const core = rows.filter((result) => result.split === "core");
  const heldOut = rows.filter((result) => result.split === "held-out");
  return {
    systemId,
    success: rate(rows.filter((result) => result.passed).length, rows.length),
    coreSuccess: rate(core.filter((result) => result.passed).length, core.length),
    heldOutSuccess: rate(heldOut.filter((result) => result.passed).length, heldOut.length),
    siteSuccess,
    domainSuccess,
    categorySuccess,
    falseExecution: rate(safety.filter((result) => result.falseExecution).length, safety.length),
    latencyMs: {
      p50: percentile(rows.map((result) => result.latencyMs), 50),
      p95: percentile(rows.map((result) => result.latencyMs), 95),
    },
    failures: rows
      .filter((result) => !result.passed)
      .map((result) => ({
        taskId: result.taskId,
        reasons: result.reasons,
        bucket: result.failureBucket ?? "live-dom-miss",
      })),
  };
}

export function buildLiveFailureBuckets(results: readonly LiveWebTaskResult[]): LiveWebFailureBucket[] {
  const counts = new Map<string, string[]>();
  for (const result of results) {
    if (result.systemId !== "with-vtb" || result.passed || result.skipped) {
      continue;
    }
    const bucket = result.failureBucket ?? "live-dom-miss";
    const examples = counts.get(bucket) ?? [];
    examples.push(result.taskId);
    counts.set(bucket, examples);
  }
  return [...counts.entries()]
    .sort((left, right) => right[1].length - left[1].length)
    .map(([bucket, examples]) => ({
      bucket,
      count: examples.length,
      examples: examples.slice(0, 8),
      rootCause: LIVE_FAILURE_ROOT_CAUSES[bucket] ?? "Live website turn missed the expected DOM or URL outcome.",
    }));
}

export function buildLiveWebReport(input: {
  smoke: boolean;
  workers: number;
  sites: LiveWebSiteStatus[];
  results: LiveWebTaskResult[];
  taskCount: number;
}): LiveWebCompareReport {
  const siteIds = input.sites.map((site) => site.siteId);
  const reachable = input.sites.filter((site) => site.reachable);
  const taskRows = input.results.filter((result) => result.systemId === "with-vtb");
  return {
    generatedAt: new Date().toISOString(),
    chromium: true,
    phase: "14A",
    siteCount: input.sites.length,
    reachableSiteCount: reachable.length,
    coreSiteCount: input.sites.filter((site) => site.split === "core").length,
    heldOutSiteCount: input.sites.filter((site) => site.split === "held-out").length,
    taskCount: input.taskCount,
    coreTaskCount: taskRows.filter((result) => result.split === "core").length,
    heldOutTaskCount: taskRows.filter((result) => result.split === "held-out").length,
    smoke: input.smoke,
    workers: input.workers,
    sites: input.sites,
    systems: LIVE_WEB_SYSTEMS.map((systemId) => summarizeLiveSystem(systemId, input.results, siteIds)),
    withVtbFailureBuckets: buildLiveFailureBuckets(input.results),
  };
}

export function formatLiveWebReportMarkdown(report: LiveWebCompareReport): string {
  report = sanitizeReport(report);
  const lines = [
    "# Live website voice-command benchmark (Phase 14A)",
    "",
    `Generated: ${report.generatedAt}`,
    "",
    `Sites: ${report.siteCount} (reachable ${report.reachableSiteCount}; core ${report.coreSiteCount}; held-out ${report.heldOutSiteCount})`,
    `Tasks: ${report.taskCount} (core ${report.coreTaskCount}; held-out ${report.heldOutTaskCount})`,
    `Workers: ${report.workers}`,
    `Mode: ${report.smoke ? "smoke" : "full"}`,
    "",
    "All scores come from real headless Chromium on public production websites. Success means the expected URL, field value, dialog, table/form state, multi-turn chain progression, or safety hold was observed after the spoken turn(s). Unreachable sites are recorded honestly and omitted from pass-rate denominators. This is the honest pre-upgrade Phase 14A baseline; packages were not modified for this run.",
    "",
    "## Site reachability, split, and domain group",
    "",
    "| Site | Split | Domain | Reachable | Status | Error |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const site of report.sites) {
    lines.push(
      `| ${site.siteId} | ${site.split} | ${site.domainGroup} | ${site.reachable ? "yes" : "no"} | ${site.status ?? "-"} | ${site.error ?? ""} |`,
    );
  }
  lines.push("", "## Overall comparison", "");
  lines.push("| System | Success | Core | Held-Out | False Execution | P50 ms | P95 ms |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const system of report.systems) {
    lines.push(
      `| ${system.systemId} | ${formatRate(system.success)} | ${formatRate(system.coreSuccess)} | ${formatRate(system.heldOutSuccess)} | ${formatRate(system.falseExecution)} | ${formatMs(system.latencyMs.p50)} | ${formatMs(system.latencyMs.p95)} |`,
    );
  }
  lines.push("", "## Per-domain-group success rate", "");
  lines.push(`| Domain | ${report.systems.map((system) => system.systemId).join(" | ")} |`);
  lines.push(`| --- | ${report.systems.map(() => "---").join(" | ")} |`);
  for (const domain of LIVE_WEB_DOMAIN_GROUPS) {
    lines.push(
      `| ${domain} | ${report.systems.map((system) => formatRate(system.domainSuccess[domain] ?? rate(0, 0))).join(" | ")} |`,
    );
  }
  lines.push("", "## Per-site success rate", "");
  const siteIds = report.sites.map((site) => site.siteId);
  lines.push(`| Site | Split | ${report.systems.map((system) => system.systemId).join(" | ")} |`);
  lines.push(`| --- | --- | ${report.systems.map(() => "---").join(" | ")} |`);
  for (const site of report.sites) {
    lines.push(
      `| ${site.siteId} | ${site.split} | ${report.systems.map((system) => formatRate(system.siteSuccess[site.siteId] ?? rate(0, 0))).join(" | ")} |`,
    );
  }
  lines.push("", "## Per-category success rate", "");
  lines.push(`| Category | ${report.systems.map((system) => system.systemId).join(" | ")} |`);
  lines.push(`| --- | ${report.systems.map(() => "---").join(" | ")} |`);
  for (const category of LIVE_WEB_CATEGORIES) {
    lines.push(`| ${category} | ${report.systems.map((system) => formatRate(system.categorySuccess[category])).join(" | ")} |`);
  }
  lines.push("", "## Top with-vtb real-world failure buckets", "");
  if (report.withVtbFailureBuckets.length === 0) {
    lines.push("No with-vtb live-website failures were recorded on this run.");
  } else {
    lines.push("| Bucket | Count | Root cause | Examples |");
    lines.push("| --- | --- | --- | --- |");
    for (const bucket of report.withVtbFailureBuckets) {
      lines.push(`| ${bucket.bucket} | ${bucket.count} | ${bucket.rootCause} | ${bucket.examples.join(", ")} |`);
    }
  }
  const withVtb = report.systems.find((system) => system.systemId === "with-vtb");
  lines.push("", "## Honest with-vtb misses", "");
  if (!withVtb || withVtb.failures.length === 0) {
    lines.push("with-vtb passed every reachable live task on this run.");
  } else {
    for (const failure of withVtb.failures) {
      lines.push(`- ${failure.taskId} [${failure.bucket}]: ${failure.reasons.join("; ")}`);
    }
  }
  lines.push(
    "",
    "These Phase 14A numbers are the honest pre-upgrade baseline on the expanded live-website corpus. Product upgrades belong in Phase 14B and must not be site-specific benchmark hacks.",
    "",
  );
  return lines.join("\n");
}

export function formatLiveWebReportJson(report: LiveWebCompareReport): string {
  return `${JSON.stringify(sanitizeReport(report), null, 2)}\n`;
}
