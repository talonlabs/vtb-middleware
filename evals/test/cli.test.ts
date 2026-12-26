import { describe, expect, it } from "vitest";
import { parseEvalCliArgs, runEvalCli } from "../src/cli.ts";
import type { ColdStartEvalReport } from "../src/report.ts";
import { runColdStartEval } from "../src/cold-start.ts";

function stripLatency(report: ColdStartEvalReport): unknown {
  return {
    ...report,
    solvers: report.solvers.map((solver) => ({
      ...solver,
      latencyMs: { p50: 0, p95: 0 },
    })),
  };
}

describe("cold-start eval CLI", () => {
  it("parses seed, samples, format, and check-gates flags", () => {
    expect(
      parseEvalCliArgs(["--seed", "42", "--samples", "720", "--format", "json", "--check-gates"]),
    ).toEqual({
      seed: 42,
      samples: 720,
      format: "json",
      checkGates: true,
    });
  });

  it("defaults to seed 42, 720 samples, markdown, and gates off", () => {
    expect(parseEvalCliArgs([])).toEqual({
      seed: 42,
      samples: 720,
      format: "markdown",
      checkGates: false,
    });
  });

  it("rejects an unknown format", () => {
    expect(() => parseEvalCliArgs(["--format", "yaml"])).toThrow(/--format/);
  });

  it("evaluates oracle, heuristic, and matcher solvers", async () => {
    const report = await runColdStartEval({ seed: 42, samples: 60 });
    expect(report.seed).toBe(42);
    expect(report.sampleCount).toBe(60);
    expect(report.solvers.map((solver) => solver.solverName)).toEqual([
      "oracle-baseline",
      "heuristic-baseline",
      "@talonlabs/matcher",
    ]);

    const oracle = report.solvers[0];
    expect(oracle?.top1MatchAccuracy.overall).toBe(1);
    expect(oracle?.falseExecutionRate).toBe(0);
    expect(oracle?.top1MatchAccuracy.en).toBe(1);
    expect(oracle?.top1MatchAccuracy.zh).toBe(1);
    expect(oracle?.top1MatchAccuracy.mixed).toBe(1);
    expect(oracle?.top1MatchAccuracy.crossLingual).toBe(1);
    expect(oracle?.negativeBreakdown.missing_target.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.unexecutable_target.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.duplicate_name_decoy.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.high_risk_confirmation.sampleCount).toBeGreaterThan(0);
    expect(oracle?.confusionMatrix.execute.execute).toBeGreaterThan(0);

    for (const solver of report.solvers) {
      expect(solver.ece.ece).toBeGreaterThanOrEqual(0);
      expect(solver.latencyMs.p50).toBeGreaterThanOrEqual(0);
      expect(solver.latencyMs.p95).toBeGreaterThanOrEqual(solver.latencyMs.p50);
    }
  });

  it("is deterministic for the same seed aside from measured latency", async () => {
    const first = await runColdStartEval({ seed: 7, samples: 60 });
    const second = await runColdStartEval({ seed: 7, samples: 60 });
    expect(stripLatency(first)).toEqual(stripLatency(second));
  });

  it("writes JSON to stdout and exits 0 when gates pass", async () => {
    let stdout = "";
    let stderr = "";
    const code = await runEvalCli(
      ["--seed", "42", "--samples", "60", "--format", "json", "--check-gates"],
      {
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
      },
    );

    expect(code).toBe(0);
    expect(stderr).toBe("");
    const parsed = JSON.parse(stdout) as ColdStartEvalReport;
    expect(parsed.sampleCount).toBe(60);
    expect(parsed.solvers).toHaveLength(3);
  });

  it("exits non-zero when --check-gates sees a false execution", async () => {
    let stdout = "";
    let stderr = "";
    const failing: ColdStartEvalReport = {
      seed: 1,
      sampleCount: 1,
      binCount: 10,
      solvers: [
        {
          solverName: "@talonlabs/matcher",
          sampleCount: 1,
          top1MatchAccuracy: {
            overall: 0,
            en: 0,
            zh: 0,
            mixed: 0,
            crossLingual: 0,
          },
          falseExecutionRate: 1,
          ece: { ece: 0, binCount: 10, sampleCount: 1, bins: [] },
          latencyMs: { p50: 1, p95: 1 },
          negativeBreakdown: {
            missing_target: {
              sampleCount: 1,
              top1MatchAccuracy: 0,
              falseExecutionCount: 1,
              falseExecutionRate: 1,
              decisions: { execute: 1, confirm: 0, reject: 0 },
            },
            unexecutable_target: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
            duplicate_name_decoy: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
            high_risk_confirmation: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
          },
          confusionMatrix: {
            execute: { execute: 0, confirm: 0, reject: 0 },
            confirm: { execute: 0, confirm: 0, reject: 0 },
            reject: { execute: 1, confirm: 0, reject: 0 },
          },
        },
      ],
    };

    const code = await runEvalCli(["--format", "json", "--check-gates"], {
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
      runColdStartEval: async () => failing,
    });

    expect(code).toBe(1);
    expect(stdout).toContain("\"falseExecutionRate\": 1");
    expect(stderr).toContain("falseExecutionRate");
  });
});
