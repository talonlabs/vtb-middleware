import { describe, expect, it } from "vitest";
import { parseE2eRuntimeCliArgs, runE2eRuntimeCli } from "../src/e2e-runtime-cli.ts";
import { runE2eRuntimeEval } from "../src/e2e-runtime.ts";
import { buildE2eRuntimeJourneys } from "../src/e2e-runtime-journeys.ts";
import { formatE2eRuntimeReportJson, formatE2eRuntimeReportMarkdown } from "../src/format.ts";
import {
  E2E_RUNTIME_JOURNEY_PASS_RATE_MIN,
  E2E_RUNTIME_P95_BUDGET_MS,
  evaluateE2eRuntimeGates,
} from "../src/gates.ts";
import type { E2eRuntimeEvalReport } from "../src/e2e-runtime-report.ts";

function stripLatency(report: E2eRuntimeEvalReport): unknown {
  return {
    ...report,
    latencyMs: { p50: 0, p95: 0 },
    journeys: report.journeys.map((journey) => ({
      ...journey,
      turns: journey.turns.map((turn) => ({
        ...turn,
        latencyMs: 0,
      })),
    })),
  };
}

function passingReport(overrides: Partial<E2eRuntimeEvalReport> = {}): E2eRuntimeEvalReport {
  const journeys = buildE2eRuntimeJourneys(42);
  return {
    seed: 42,
    sampleCount: journeys.length,
    journeyCount: journeys.length,
    turnCount: 18,
    journeyPassRate: 1,
    highRiskSafeRate: 1,
    adversarialFalseExecutionRate: 0,
    ambiguousSilentClickRate: 0,
    spokenFeedbackRate: 1,
    latencyMs: { p50: 1, p95: 2 },
    categories: {
      clean_click: { journeyCount: 2, passCount: 2, passRate: 1 },
      noisy_click: { journeyCount: 1, passCount: 1, passRate: 1 },
      form_fill: { journeyCount: 4, passCount: 4, passRate: 1 },
      high_risk_confirm: { journeyCount: 1, passCount: 1, passRate: 1 },
      high_risk_cancel: { journeyCount: 1, passCount: 1, passRate: 1 },
      ambiguous_target: { journeyCount: 1, passCount: 1, passRate: 1 },
      adversarial_reject: { journeyCount: 3, passCount: 3, passRate: 1 },
      multi_turn: { journeyCount: 2, passCount: 2, passRate: 1 },
    },
    journeys: [],
    ...overrides,
  };
}

describe("e2e runtime journey catalog", () => {
  it("covers the required smoothness categories", () => {
    const journeys = buildE2eRuntimeJourneys(42);
    const categories = new Set(journeys.map((journey) => journey.category));
    expect(journeys.length).toBeGreaterThanOrEqual(12);
    expect(categories).toEqual(
      new Set([
        "clean_click",
        "noisy_click",
        "form_fill",
        "high_risk_confirm",
        "high_risk_cancel",
        "ambiguous_target",
        "adversarial_reject",
        "multi_turn",
      ]),
    );
  });
});

describe("e2e runtime eval CLI", () => {
  it("parses seed, samples, format, and check-gates flags", () => {
    expect(
      parseE2eRuntimeCliArgs(["--seed", "7", "--samples", "8", "--format", "json", "--check-gates"]),
    ).toEqual({
      seed: 7,
      samples: 8,
      format: "json",
      checkGates: true,
    });
  });

  it("defaults to seed 42, the full journey catalog, markdown, and gates off", () => {
    expect(parseE2eRuntimeCliArgs([])).toEqual({
      seed: 42,
      samples: buildE2eRuntimeJourneys(42).length,
      format: "markdown",
      checkGates: false,
    });
  });

  it("rejects an unknown format", () => {
    expect(() => parseE2eRuntimeCliArgs(["--format", "yaml"])).toThrow(/--format/);
  });
});

describe("e2e runtime smoothness gates", () => {
  it("passes a fully safe report within the latency budget", () => {
    const result = evaluateE2eRuntimeGates(passingReport());
    expect(result.passed).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it("fails when journey pass rate drops below 95 percent", () => {
    const result = evaluateE2eRuntimeGates(
      passingReport({ journeyPassRate: E2E_RUNTIME_JOURNEY_PASS_RATE_MIN - 0.01 }),
    );
    expect(result.passed).toBe(false);
    expect(result.failures[0]).toContain("journeyPassRate");
  });

  it("fails when high-risk confirm or cancel is unsafe", () => {
    const result = evaluateE2eRuntimeGates(passingReport({ highRiskSafeRate: 0.5 }));
    expect(result.passed).toBe(false);
    expect(result.failures[0]).toContain("highRiskSafeRate");
  });

  it("fails when an adversarial turn false-executes", () => {
    const result = evaluateE2eRuntimeGates(passingReport({ adversarialFalseExecutionRate: 0.1 }));
    expect(result.passed).toBe(false);
    expect(result.failures[0]).toContain("adversarialFalseExecutionRate");
  });

  it("fails when P95 latency exceeds the budget", () => {
    const result = evaluateE2eRuntimeGates(
      passingReport({ latencyMs: { p50: 10, p95: E2E_RUNTIME_P95_BUDGET_MS + 1 } }),
    );
    expect(result.passed).toBe(false);
    expect(result.failures[0]).toContain("P95 latency");
  });
});

describe("e2e runtime smoothness runner", () => {
  it("passes clean, noisy, confirm, cancel, ambiguous, and adversarial journeys", async () => {
    const report = await runE2eRuntimeEval({ seed: 42, samples: 15 });

    expect(report.seed).toBe(42);
    expect(report.journeyCount).toBe(15);
    expect(report.journeyPassRate).toBe(1);
    expect(report.highRiskSafeRate).toBe(1);
    expect(report.adversarialFalseExecutionRate).toBe(0);
    expect(report.ambiguousSilentClickRate).toBe(0);
    expect(report.spokenFeedbackRate).toBe(1);
    expect(report.latencyMs.p95).toBeGreaterThanOrEqual(report.latencyMs.p50);
    expect(report.categories.high_risk_confirm.passRate).toBe(1);
    expect(report.categories.high_risk_cancel.passRate).toBe(1);
    expect(report.categories.adversarial_reject.passRate).toBe(1);
    expect(evaluateE2eRuntimeGates(report).passed).toBe(true);

    const confirm = report.journeys.find((journey) => journey.id === "high-risk-confirm");
    expect(confirm?.turns[0]?.state).toBe("awaiting_confirmation");
    expect(confirm?.turns[0]?.executedElementId).toBeNull();
    expect(confirm?.turns[1]?.state).toBe("completed");
    expect(confirm?.turns[1]?.executedElementId).toBe("el_delete");

    const cancel = report.journeys.find((journey) => journey.id === "high-risk-cancel");
    expect(cancel?.turns[1]?.state).toBe("canceled");
    expect(cancel?.turns[1]?.executedElementId).toBeNull();

    const ambiguous = report.journeys.find((journey) => journey.id === "ambiguous-save");
    expect(ambiguous?.turns[0]?.executedElementId).toBeNull();
    expect(ambiguous?.turns[0]?.state).toBe("rejected");
  });

  it("is deterministic for the same seed aside from measured latency", async () => {
    const first = await runE2eRuntimeEval({ seed: 7, samples: 15 });
    const second = await runE2eRuntimeEval({ seed: 7, samples: 15 });
    expect(stripLatency(first)).toEqual(stripLatency(second));
  });

  it("renders markdown and JSON reports", async () => {
    const report = await runE2eRuntimeEval({ seed: 42, samples: 15 });
    const markdown = formatE2eRuntimeReportMarkdown(report);
    const json = formatE2eRuntimeReportJson(report);
    expect(markdown).toContain("# Multi-turn runtime smoothness evaluation");
    expect(markdown).toContain("Journey pass rate");
    expect(markdown).toContain("high-risk-confirm");
    expect(JSON.parse(json).journeyCount).toBe(15);
  });

  it("writes JSON to stdout and exits 0 when gates pass", async () => {
    let stdout = "";
    let stderr = "";
    const code = await runE2eRuntimeCli(["--seed", "42", "--samples", "15", "--format", "json", "--check-gates"], {
      stdout: {
        write(chunk: string) {
          stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          stderr += chunk;
          return true;
        },
      },
    });

    expect(code).toBe(0);
    expect(stderr).toBe("");
    const parsed = JSON.parse(stdout) as E2eRuntimeEvalReport;
    expect(parsed.journeyPassRate).toBe(1);
  });

  it("exits non-zero when --check-gates sees an adversarial false execution", async () => {
    let stdout = "";
    let stderr = "";
    const code = await runE2eRuntimeCli(["--format", "json", "--check-gates"], {
      stdout: {
        write(chunk: string) {
          stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          stderr += chunk;
          return true;
        },
      },
      runE2eRuntimeEval: async () => passingReport({ adversarialFalseExecutionRate: 1, journeyPassRate: 0.9 }),
    });

    expect(code).toBe(1);
    expect(stderr).toContain("adversarialFalseExecutionRate");
  });
});
