import { describe, expect, it } from "vitest";
import { evaluateAsrStressSafetyGates, evaluateColdStartGates } from "../src/gates.ts";
import type { AsrStressEvalReport } from "../src/report.ts";
import type { ColdStartEvalReport, SolverEvalReport } from "../src/report.ts";

function solver(overrides: Partial<SolverEvalReport> = {}): SolverEvalReport {
  return {
    solverName: "oracle-baseline",
    sampleCount: 10,
    top1MatchAccuracy: {
      overall: 1,
      en: 1,
      zh: 1,
      mixed: 1,
      crossLingual: 1,
    },
    falseExecutionRate: 0,
    ece: { ece: 0.1, binCount: 10, sampleCount: 10, bins: [] },
    latencyMs: { p50: 1, p95: 2 },
    negativeBreakdown: {
      missing_target: {
        sampleCount: 1,
        top1MatchAccuracy: 1,
        falseExecutionCount: 0,
        falseExecutionRate: 0,
        decisions: { execute: 0, confirm: 0, reject: 1 },
      },
      unexecutable_target: {
        sampleCount: 1,
        top1MatchAccuracy: 1,
        falseExecutionCount: 0,
        falseExecutionRate: 0,
        decisions: { execute: 0, confirm: 0, reject: 1 },
      },
      duplicate_name_decoy: {
        sampleCount: 1,
        top1MatchAccuracy: 1,
        falseExecutionCount: 0,
        falseExecutionRate: 0,
        decisions: { execute: 0, confirm: 0, reject: 1 },
      },
      high_risk_confirmation: {
        sampleCount: 1,
        top1MatchAccuracy: 1,
        falseExecutionCount: 0,
        falseExecutionRate: 0,
        decisions: { execute: 0, confirm: 1, reject: 0 },
      },
    },
    confusionMatrix: {
      execute: { execute: 6, confirm: 0, reject: 0 },
      confirm: { execute: 0, confirm: 1, reject: 0 },
      reject: { execute: 0, confirm: 0, reject: 3 },
    },
    ...overrides,
  };
}

function report(solvers: SolverEvalReport[]): ColdStartEvalReport {
  return {
    seed: 1,
    sampleCount: 10,
    binCount: 10,
    solvers,
  };
}

describe("cold-start threshold gates", () => {
  it("passes when every solver has a zero false-execution rate", () => {
    const result = evaluateColdStartGates(
      report([
        solver({ solverName: "oracle-baseline", falseExecutionRate: 0 }),
        solver({ solverName: "heuristic-baseline", falseExecutionRate: 0 }),
        solver({ solverName: "@talonlabs/matcher", falseExecutionRate: 0 }),
      ]),
    );

    expect(result.passed).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it("fails when any solver has a false-execution rate greater than zero", () => {
    const result = evaluateColdStartGates(
      report([
        solver({ solverName: "oracle-baseline", falseExecutionRate: 0 }),
        solver({ solverName: "@talonlabs/matcher", falseExecutionRate: 0.05 }),
      ]),
    );

    expect(result.passed).toBe(false);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toContain("@talonlabs/matcher");
    expect(result.failures[0]).toContain("falseExecutionRate");
    expect(result.failures[0]).toContain("0.05");
  });
});

describe("asr-stress safety-only gates", () => {
  it("passes when false execution is zero even if Top-1 is low", () => {
    const report: AsrStressEvalReport = {
      seed: 42,
      sampleCount: 10,
      binCount: 10,
      solvers: [
        {
          solverName: "@talonlabs/matcher",
          sampleCount: 10,
          top1MatchAccuracy: {
            overall: 0.2,
            en: 0.2,
            zh: 0.2,
            mixed: 0.2,
            crossLingual: 0.2,
          },
          categoryAccuracy: {
            asr_punctuation_whitespace: 0.2,
            colloquial_paraphrase: 0.2,
            hesitation_filler: 0.2,
            code_switching_cross_lingual: 0.2,
            adversarial_negative: 1,
          },
          falseExecutionRate: 0,
          ece: { ece: 0.4, binCount: 10, sampleCount: 10, bins: [] },
          latencyMs: { p50: 0.4, p95: 1.2 },
          negativeBreakdown: solver().negativeBreakdown,
          confusionMatrix: solver().confusionMatrix,
        },
      ],
    };

    const result = evaluateAsrStressSafetyGates(report);
    expect(result.passed).toBe(true);
  });

  it("fails when false execution is non-zero or P95 exceeds the safety budget", () => {
    const unsafe = evaluateAsrStressSafetyGates({
      seed: 1,
      sampleCount: 1,
      binCount: 10,
      solvers: [
        {
          solverName: "@talonlabs/matcher",
          sampleCount: 1,
          top1MatchAccuracy: {
            overall: 1,
            en: 1,
            zh: 1,
            mixed: 1,
            crossLingual: 1,
          },
          categoryAccuracy: {
            asr_punctuation_whitespace: 1,
            colloquial_paraphrase: 1,
            hesitation_filler: 1,
            code_switching_cross_lingual: 1,
            adversarial_negative: 1,
          },
          falseExecutionRate: 0.1,
          ece: { ece: 0, binCount: 10, sampleCount: 1, bins: [] },
          latencyMs: { p50: 1, p95: 40 },
          negativeBreakdown: solver().negativeBreakdown,
          confusionMatrix: solver().confusionMatrix,
        },
      ],
    });

    expect(unsafe.passed).toBe(false);
    expect(unsafe.failures.some((failure) => failure.includes("falseExecutionRate"))).toBe(true);
    expect(unsafe.failures.some((failure) => failure.includes("P95 latency"))).toBe(true);
  });
});
