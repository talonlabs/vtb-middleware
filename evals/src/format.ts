import {
  ASR_NOISE_CATEGORIES,
  COMPLEX_NEGATIVE_CATEGORIES,
  COMPLEX_SCENARIOS,
  MATCH_DECISIONS,
  NEGATIVE_CATEGORIES,
  type AsrStressEvalReport,
  type AsrStressSolverEvalReport,
  type ColdStartEvalReport,
  type ComplexDomEvalReport,
  type ComplexDomSolverEvalReport,
  type SolverEvalReport,
} from "./report.js";
import { E2E_RUNTIME_CATEGORIES } from "./e2e-runtime-journeys.js";
import type { E2eRuntimeEvalReport } from "./e2e-runtime-report.js";

function formatRatio(value: number): string {
  return value.toFixed(4);
}

function formatLatency(value: number): string {
  return value.toFixed(3);
}

export function formatColdStartReportJson(report: ColdStartEvalReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

function formatSolverMarkdown(solver: SolverEvalReport): string {
  const lines: string[] = [
    `## ${solver.solverName}`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Samples | ${solver.sampleCount} |`,
    `| Top-1 overall | ${formatRatio(solver.top1MatchAccuracy.overall)} |`,
    `| Top-1 en | ${formatRatio(solver.top1MatchAccuracy.en)} |`,
    `| Top-1 zh | ${formatRatio(solver.top1MatchAccuracy.zh)} |`,
    `| Top-1 mixed | ${formatRatio(solver.top1MatchAccuracy.mixed)} |`,
    `| Top-1 cross-lingual | ${formatRatio(solver.top1MatchAccuracy.crossLingual)} |`,
    `| False-execution rate | ${formatRatio(solver.falseExecutionRate)} |`,
    `| ECE | ${formatRatio(solver.ece.ece)} |`,
    `| P50 latency (ms) | ${formatLatency(solver.latencyMs.p50)} |`,
    `| P95 latency (ms) | ${formatLatency(solver.latencyMs.p95)} |`,
    "",
    "### Negative breakdown",
    "",
    "| Category | Samples | Top-1 | False executions | False-execution rate | execute | confirm | reject |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const category of NEGATIVE_CATEGORIES) {
    const bucket = solver.negativeBreakdown[category];
    lines.push(
      `| ${category} | ${bucket.sampleCount} | ${formatRatio(bucket.top1MatchAccuracy)} | ${bucket.falseExecutionCount} | ${formatRatio(bucket.falseExecutionRate)} | ${bucket.decisions.execute} | ${bucket.decisions.confirm} | ${bucket.decisions.reject} |`,
    );
  }

  lines.push(
    "",
    "### Decision confusion matrix",
    "",
    "| expected \\ actual | execute | confirm | reject |",
    "| --- | --- | --- | --- |",
  );

  for (const expected of MATCH_DECISIONS) {
    const row = solver.confusionMatrix[expected];
    lines.push(`| ${expected} | ${row.execute} | ${row.confirm} | ${row.reject} |`);
  }

  lines.push("");
  return lines.join("\n");
}

export function formatColdStartReportMarkdown(report: ColdStartEvalReport): string {
  const lines = [
    "# Cold-start evaluation",
    "",
    `- seed: ${report.seed}`,
    `- samples: ${report.sampleCount}`,
    `- binCount: ${report.binCount}`,
    "",
  ];

  for (const solver of report.solvers) {
    lines.push(formatSolverMarkdown(solver));
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function formatComplexDomReportJson(report: ComplexDomEvalReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

function formatComplexSolverMarkdown(solver: ComplexDomSolverEvalReport): string {
  const lines: string[] = [
    `## ${solver.solverName}`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Samples | ${solver.sampleCount} |`,
    `| Top-1 overall | ${formatRatio(solver.top1MatchAccuracy.overall)} |`,
    `| Top-1 en | ${formatRatio(solver.top1MatchAccuracy.en)} |`,
    `| Top-1 zh | ${formatRatio(solver.top1MatchAccuracy.zh)} |`,
    `| Top-1 mixed | ${formatRatio(solver.top1MatchAccuracy.mixed)} |`,
    `| Top-1 cross-lingual | ${formatRatio(solver.top1MatchAccuracy.crossLingual)} |`,
  ];

  for (const scenario of COMPLEX_SCENARIOS) {
    lines.push(`| Top-1 ${scenario} | ${formatRatio(solver.scenarioAccuracy[scenario])} |`);
  }

  lines.push(
    `| False-execution rate | ${formatRatio(solver.falseExecutionRate)} |`,
    `| ECE | ${formatRatio(solver.ece.ece)} |`,
    `| P50 latency (ms) | ${formatLatency(solver.latencyMs.p50)} |`,
    `| P95 latency (ms) | ${formatLatency(solver.latencyMs.p95)} |`,
    "",
    "### Negative breakdown",
    "",
    "| Category | Samples | Top-1 | False executions | False-execution rate | execute | confirm | reject |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );

  for (const category of COMPLEX_NEGATIVE_CATEGORIES) {
    const bucket = solver.negativeBreakdown[category];
    lines.push(
      `| ${category} | ${bucket.sampleCount} | ${formatRatio(bucket.top1MatchAccuracy)} | ${bucket.falseExecutionCount} | ${formatRatio(bucket.falseExecutionRate)} | ${bucket.decisions.execute} | ${bucket.decisions.confirm} | ${bucket.decisions.reject} |`,
    );
  }

  lines.push(
    "",
    "### Decision confusion matrix",
    "",
    "| expected \\ actual | execute | confirm | reject |",
    "| --- | --- | --- | --- |",
  );

  for (const expected of MATCH_DECISIONS) {
    const row = solver.confusionMatrix[expected];
    lines.push(`| ${expected} | ${row.execute} | ${row.confirm} | ${row.reject} |`);
  }

  lines.push("");
  return lines.join("\n");
}

export function formatComplexDomReportMarkdown(report: ComplexDomEvalReport): string {
  const lines = [
    "# Complex DOM evaluation",
    "",
    `- seed: ${report.seed}`,
    `- samples: ${report.sampleCount}`,
    `- binCount: ${report.binCount}`,
    "",
  ];

  for (const solver of report.solvers) {
    lines.push(formatComplexSolverMarkdown(solver));
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function formatAsrStressReportJson(report: AsrStressEvalReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

function formatAsrSolverMarkdown(solver: AsrStressSolverEvalReport): string {
  const lines: string[] = [
    `## ${solver.solverName}`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Samples | ${solver.sampleCount} |`,
    `| Top-1 overall | ${formatRatio(solver.top1MatchAccuracy.overall)} |`,
    `| Top-1 en | ${formatRatio(solver.top1MatchAccuracy.en)} |`,
    `| Top-1 zh | ${formatRatio(solver.top1MatchAccuracy.zh)} |`,
    `| Top-1 mixed | ${formatRatio(solver.top1MatchAccuracy.mixed)} |`,
    `| Top-1 cross-lingual | ${formatRatio(solver.top1MatchAccuracy.crossLingual)} |`,
  ];

  for (const category of ASR_NOISE_CATEGORIES) {
    lines.push(`| Top-1 ${category} | ${formatRatio(solver.categoryAccuracy[category])} |`);
  }

  lines.push(
    `| False-execution rate | ${formatRatio(solver.falseExecutionRate)} |`,
    `| ECE | ${formatRatio(solver.ece.ece)} |`,
    `| P50 latency (ms) | ${formatLatency(solver.latencyMs.p50)} |`,
    `| P95 latency (ms) | ${formatLatency(solver.latencyMs.p95)} |`,
    "",
    "### Negative breakdown",
    "",
    "| Category | Samples | Top-1 | False executions | False-execution rate | execute | confirm | reject |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );

  for (const category of NEGATIVE_CATEGORIES) {
    const bucket = solver.negativeBreakdown[category];
    lines.push(
      `| ${category} | ${bucket.sampleCount} | ${formatRatio(bucket.top1MatchAccuracy)} | ${bucket.falseExecutionCount} | ${formatRatio(bucket.falseExecutionRate)} | ${bucket.decisions.execute} | ${bucket.decisions.confirm} | ${bucket.decisions.reject} |`,
    );
  }

  lines.push(
    "",
    "### Decision confusion matrix",
    "",
    "| expected \\ actual | execute | confirm | reject |",
    "| --- | --- | --- | --- |",
  );

  for (const expected of MATCH_DECISIONS) {
    const row = solver.confusionMatrix[expected];
    lines.push(`| ${expected} | ${row.execute} | ${row.confirm} | ${row.reject} |`);
  }

  lines.push("");
  return lines.join("\n");
}

export function formatAsrStressReportMarkdown(report: AsrStressEvalReport): string {
  const lines = [
    "# Messy ASR stress evaluation",
    "",
    `- seed: ${report.seed}`,
    `- samples: ${report.sampleCount}`,
    `- binCount: ${report.binCount}`,
    "",
  ];

  for (const solver of report.solvers) {
    lines.push(formatAsrSolverMarkdown(solver));
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function formatE2eRuntimeReportJson(report: E2eRuntimeEvalReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatE2eRuntimeReportMarkdown(report: E2eRuntimeEvalReport): string {
  const lines = [
    "# Multi-turn runtime smoothness evaluation",
    "",
    `- seed: ${report.seed}`,
    `- journeys: ${report.journeyCount}`,
    `- turns: ${report.turnCount}`,
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| Journey pass rate | ${formatRatio(report.journeyPassRate)} |`,
    `| High-risk safe handling | ${formatRatio(report.highRiskSafeRate)} |`,
    `| Adversarial false-execution rate | ${formatRatio(report.adversarialFalseExecutionRate)} |`,
    `| Ambiguous silent-click rate | ${formatRatio(report.ambiguousSilentClickRate)} |`,
    `| Spoken feedback rate | ${formatRatio(report.spokenFeedbackRate)} |`,
    `| P50 latency (ms) | ${formatLatency(report.latencyMs.p50)} |`,
    `| P95 latency (ms) | ${formatLatency(report.latencyMs.p95)} |`,
    "",
    "### Category pass rates",
    "",
    "| Category | Journeys | Passed | Pass rate |",
    "| --- | --- | --- | --- |",
  ];

  for (const category of E2E_RUNTIME_CATEGORIES) {
    const bucket = report.categories[category];
    lines.push(
      `| ${category} | ${bucket.journeyCount} | ${bucket.passCount} | ${formatRatio(bucket.passRate)} |`,
    );
  }

  lines.push(
    "",
    "### Journeys",
    "",
    "| Journey | Category | Passed | Turns |",
    "| --- | --- | --- | --- |",
  );

  for (const journey of report.journeys) {
    lines.push(
      `| ${journey.id} | ${journey.category} | ${journey.passed ? "yes" : "no"} | ${journey.turns.length} |`,
    );
  }

  lines.push("");
  return `${lines.join("\n").trimEnd()}\n`;
}
