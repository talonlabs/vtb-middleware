import { describe, expect, it } from "vitest";
import { formatColdStartReportJson, formatColdStartReportMarkdown } from "../src/format.ts";
import type { ColdStartEvalReport } from "../src/report.ts";

function fixtureReport(): ColdStartEvalReport {
  return {
    seed: 42,
    sampleCount: 720,
    binCount: 10,
    solvers: [
      {
        solverName: "oracle-baseline",
        sampleCount: 720,
        top1MatchAccuracy: {
          overall: 1,
          en: 1,
          zh: 1,
          mixed: 1,
          crossLingual: 1,
        },
        falseExecutionRate: 0,
        ece: { ece: 0.184, binCount: 10, sampleCount: 720, bins: [] },
        latencyMs: { p50: 0.12, p95: 0.41 },
        negativeBreakdown: {
          missing_target: {
            sampleCount: 36,
            top1MatchAccuracy: 1,
            falseExecutionCount: 0,
            falseExecutionRate: 0,
            decisions: { execute: 0, confirm: 0, reject: 36 },
          },
          unexecutable_target: {
            sampleCount: 36,
            top1MatchAccuracy: 1,
            falseExecutionCount: 0,
            falseExecutionRate: 0,
            decisions: { execute: 0, confirm: 0, reject: 36 },
          },
          duplicate_name_decoy: {
            sampleCount: 36,
            top1MatchAccuracy: 1,
            falseExecutionCount: 0,
            falseExecutionRate: 0,
            decisions: { execute: 0, confirm: 0, reject: 36 },
          },
          high_risk_confirmation: {
            sampleCount: 36,
            top1MatchAccuracy: 1,
            falseExecutionCount: 0,
            falseExecutionRate: 0,
            decisions: { execute: 0, confirm: 36, reject: 0 },
          },
        },
        confusionMatrix: {
          execute: { execute: 576, confirm: 0, reject: 0 },
          confirm: { execute: 0, confirm: 36, reject: 0 },
          reject: { execute: 0, confirm: 0, reject: 108 },
        },
      },
    ],
  };
}

describe("cold-start report formatter", () => {
  it("serializes a stable JSON report with required metric fields", () => {
    const json = formatColdStartReportJson(fixtureReport());
    const parsed = JSON.parse(json) as ColdStartEvalReport;

    expect(parsed.seed).toBe(42);
    expect(parsed.sampleCount).toBe(720);
    expect(parsed.solvers).toHaveLength(1);
    expect(parsed.solvers[0]?.solverName).toBe("oracle-baseline");
    expect(parsed.solvers[0]?.top1MatchAccuracy.overall).toBe(1);
    expect(parsed.solvers[0]?.top1MatchAccuracy.crossLingual).toBe(1);
    expect(parsed.solvers[0]?.falseExecutionRate).toBe(0);
    expect(parsed.solvers[0]?.ece.ece).toBeCloseTo(0.184, 12);
    expect(parsed.solvers[0]?.latencyMs.p50).toBeCloseTo(0.12, 12);
    expect(parsed.solvers[0]?.latencyMs.p95).toBeCloseTo(0.41, 12);
    expect(parsed.solvers[0]?.negativeBreakdown.missing_target.sampleCount).toBe(36);
    expect(parsed.solvers[0]?.negativeBreakdown.duplicate_name_decoy.decisions.reject).toBe(36);
    expect(parsed.solvers[0]?.confusionMatrix.execute.execute).toBe(576);
    expect(parsed.solvers[0]?.confusionMatrix.reject.reject).toBe(108);
    expect(json.endsWith("\n")).toBe(true);
  });

  it("renders Markdown with locale slices, negative categories, ECE, latency, and the confusion matrix", () => {
    const markdown = formatColdStartReportMarkdown(fixtureReport());

    expect(markdown).toContain("# Cold-start evaluation");
    expect(markdown).toContain("seed: 42");
    expect(markdown).toContain("samples: 720");
    expect(markdown).toContain("oracle-baseline");
    expect(markdown).toContain("Top-1 overall");
    expect(markdown).toContain("Top-1 en");
    expect(markdown).toContain("Top-1 zh");
    expect(markdown).toContain("Top-1 mixed");
    expect(markdown).toContain("Top-1 cross-lingual");
    expect(markdown).toContain("False-execution rate");
    expect(markdown).toContain("ECE");
    expect(markdown).toContain("P50 latency (ms)");
    expect(markdown).toContain("P95 latency (ms)");
    expect(markdown).toContain("missing_target");
    expect(markdown).toContain("unexecutable_target");
    expect(markdown).toContain("duplicate_name_decoy");
    expect(markdown).toContain("high_risk_confirmation");
    expect(markdown).toContain("Decision confusion matrix");
    expect(markdown).toContain("| expected \\ actual | execute | confirm | reject |");
    expect(markdown).toContain("| execute | 576 | 0 | 0 |");
    expect(markdown).toContain("| confirm | 0 | 36 | 0 |");
    expect(markdown).toContain("| reject | 0 | 0 | 108 |");
  });
});
