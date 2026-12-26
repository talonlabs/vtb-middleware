import { describe, expect, it } from "vitest";
import {
  generateAsrStressDataset,
  summarizeAsrStressDataset,
} from "../../tools/synth-gen/src/index.ts";
import { parseAsrStressCliArgs, runAsrStressCli } from "../src/asr-stress-cli.ts";
import { runAsrStressEval } from "../src/asr-stress.ts";
import { formatAsrStressReportJson, formatAsrStressReportMarkdown } from "../src/format.ts";
import { evaluateAsrStressGates } from "../src/gates.ts";
import type { AsrStressEvalReport } from "../src/report.ts";

function stripLatency(report: AsrStressEvalReport): unknown {
  return {
    ...report,
    solvers: report.solvers.map((solver) => ({
      ...solver,
      latencyMs: { p50: 0, p95: 0 },
    })),
  };
}

describe("ASR stress dataset contract", () => {
  it("meets coverage gates used by the asr-stress harness", () => {
    const dataset = generateAsrStressDataset({ seed: 2026 });
    const summary = summarizeAsrStressDataset(dataset);

    expect(dataset.length).toBeGreaterThanOrEqual(1000);
    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);
    expect(summary.byLanguage.en).toBeGreaterThan(0);
    expect(summary.byLanguage.zh).toBeGreaterThan(0);
    expect(summary.byLanguage.mixed).toBeGreaterThan(0);
    expect(summary.crossLingualCount).toBeGreaterThan(0);
    expect(Object.keys(summary.byNoiseCategory)).toEqual(
      expect.arrayContaining([
        "asr_punctuation_whitespace",
        "colloquial_paraphrase",
        "hesitation_filler",
        "code_switching_cross_lingual",
        "adversarial_negative",
      ]),
    );
  });
});

describe("asr-stress eval CLI", () => {
  it("parses seed, samples, format, and check-gates flags", () => {
    expect(
      parseAsrStressCliArgs(["--seed", "42", "--samples", "1000", "--format", "json", "--check-gates"]),
    ).toEqual({
      seed: 42,
      samples: 1000,
      format: "json",
      checkGates: true,
      safetyOnly: false,
    });
  });

  it("parses the safety-only flag", () => {
    expect(parseAsrStressCliArgs(["--safety-only"])).toEqual({
      seed: 42,
      samples: 1000,
      format: "markdown",
      checkGates: false,
      safetyOnly: true,
    });
  });

  it("defaults to seed 42, 1000 samples, markdown, and gates off", () => {
    expect(parseAsrStressCliArgs([])).toEqual({
      seed: 42,
      samples: 1000,
      format: "markdown",
      checkGates: false,
      safetyOnly: false,
    });
  });

  it("rejects an unknown format", () => {
    expect(() => parseAsrStressCliArgs(["--format", "yaml"])).toThrow(/--format/);
  });

  it("evaluates oracle, heuristic, and matcher solvers with category slices", async () => {
    const report = await runAsrStressEval({ seed: 42, samples: 50 });
    expect(report.seed).toBe(42);
    expect(report.sampleCount).toBe(50);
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
    expect(oracle?.categoryAccuracy.asr_punctuation_whitespace).toBe(1);
    expect(oracle?.categoryAccuracy.colloquial_paraphrase).toBe(1);
    expect(oracle?.categoryAccuracy.hesitation_filler).toBe(1);
    expect(oracle?.categoryAccuracy.code_switching_cross_lingual).toBe(1);
    expect(oracle?.categoryAccuracy.adversarial_negative).toBe(1);
    expect(oracle?.negativeBreakdown.missing_target.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.unexecutable_target.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.duplicate_name_decoy.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.high_risk_confirmation.sampleCount).toBeGreaterThan(0);

    for (const solver of report.solvers) {
      expect(solver.ece.ece).toBeGreaterThanOrEqual(0);
      expect(solver.latencyMs.p50).toBeGreaterThanOrEqual(0);
      expect(solver.latencyMs.p95).toBeGreaterThanOrEqual(solver.latencyMs.p50);
      expect(solver.falseExecutionRate).toBe(0);
    }
  });

  it("is deterministic for the same seed aside from measured latency", async () => {
    const first = await runAsrStressEval({ seed: 7, samples: 50 });
    const second = await runAsrStressEval({ seed: 7, samples: 50 });
    expect(stripLatency(first)).toEqual(stripLatency(second));
  });

  it("writes JSON to stdout and exits 0 when gates pass", async () => {
    let stdout = "";
    let stderr = "";
    const code = await runAsrStressCli(
      ["--seed", "42", "--samples", "50", "--format", "json", "--check-gates"],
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
    const parsed = JSON.parse(stdout) as AsrStressEvalReport;
    expect(parsed.sampleCount).toBe(50);
    expect(parsed.solvers).toHaveLength(3);
  });

  it("exits 0 for --safety-only when false execution is zero", async () => {
    let stdout = "";
    let stderr = "";
    const code = await runAsrStressCli(
      ["--seed", "42", "--samples", "50", "--format", "json", "--safety-only"],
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
    const parsed = JSON.parse(stdout) as AsrStressEvalReport;
    expect(parsed.solvers.every((solver) => solver.falseExecutionRate === 0)).toBe(true);
  });

  it("exits non-zero when --check-gates sees a false execution", async () => {
    let stdout = "";
    let stderr = "";
    const failing: AsrStressEvalReport = {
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
          categoryAccuracy: {
            asr_punctuation_whitespace: 0,
            colloquial_paraphrase: 0,
            hesitation_filler: 0,
            code_switching_cross_lingual: 0,
            adversarial_negative: 0,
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

    const code = await runAsrStressCli(["--format", "json", "--check-gates"], {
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
      runAsrStressEval: async () => failing,
    });

    expect(code).toBe(1);
    expect(stdout).toContain("\"falseExecutionRate\": 1");
    expect(stderr).toContain("falseExecutionRate");
  });
});

describe("asr-stress threshold gates and formatter", () => {
  it("passes when every solver has a zero false-execution rate", () => {
    const result = evaluateAsrStressGates({
      seed: 1,
      sampleCount: 10,
      binCount: 10,
      solvers: [
        {
          solverName: "oracle-baseline",
          sampleCount: 10,
          top1MatchAccuracy: { overall: 1, en: 1, zh: 1, mixed: 1, crossLingual: 1 },
          categoryAccuracy: {
            asr_punctuation_whitespace: 1,
            colloquial_paraphrase: 1,
            hesitation_filler: 1,
            code_switching_cross_lingual: 1,
            adversarial_negative: 1,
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
        },
      ],
    });

    expect(result.passed).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it("fails when any solver has a false-execution rate greater than zero", () => {
    const result = evaluateAsrStressGates({
      seed: 1,
      sampleCount: 10,
      binCount: 10,
      solvers: [
        {
          solverName: "@talonlabs/matcher",
          sampleCount: 10,
          top1MatchAccuracy: { overall: 0.5, en: 0.5, zh: 0.5, mixed: 0.5, crossLingual: 0.5 },
          categoryAccuracy: {
            asr_punctuation_whitespace: 0.5,
            colloquial_paraphrase: 0.5,
            hesitation_filler: 0.5,
            code_switching_cross_lingual: 0.5,
            adversarial_negative: 0.5,
          },
          falseExecutionRate: 0.05,
          ece: { ece: 0.2, binCount: 10, sampleCount: 10, bins: [] },
          latencyMs: { p50: 1, p95: 2 },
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
            execute: { execute: 5, confirm: 0, reject: 0 },
            confirm: { execute: 0, confirm: 0, reject: 0 },
            reject: { execute: 1, confirm: 0, reject: 4 },
          },
        },
      ],
    });

    expect(result.passed).toBe(false);
    expect(result.failures[0]).toContain("@talonlabs/matcher");
    expect(result.failures[0]).toContain("falseExecutionRate");
  });

  it("renders Markdown with category slices, locale slices, ECE, and latency", () => {
    const markdown = formatAsrStressReportMarkdown({
      seed: 42,
      sampleCount: 1000,
      binCount: 10,
      solvers: [
        {
          solverName: "oracle-baseline",
          sampleCount: 1000,
          top1MatchAccuracy: { overall: 1, en: 1, zh: 1, mixed: 1, crossLingual: 1 },
          categoryAccuracy: {
            asr_punctuation_whitespace: 1,
            colloquial_paraphrase: 1,
            hesitation_filler: 1,
            code_switching_cross_lingual: 1,
            adversarial_negative: 1,
          },
          falseExecutionRate: 0,
          ece: { ece: 0.12, binCount: 10, sampleCount: 1000, bins: [] },
          latencyMs: { p50: 0.2, p95: 0.5 },
          negativeBreakdown: {
            missing_target: {
              sampleCount: 50,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 50 },
            },
            unexecutable_target: {
              sampleCount: 50,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 50 },
            },
            duplicate_name_decoy: {
              sampleCount: 50,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 50 },
            },
            high_risk_confirmation: {
              sampleCount: 50,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 50, reject: 0 },
            },
          },
          confusionMatrix: {
            execute: { execute: 800, confirm: 0, reject: 0 },
            confirm: { execute: 0, confirm: 50, reject: 0 },
            reject: { execute: 0, confirm: 0, reject: 150 },
          },
        },
      ],
    });

    expect(markdown).toContain("# Messy ASR stress evaluation");
    expect(markdown).toContain("Top-1 asr_punctuation_whitespace");
    expect(markdown).toContain("Top-1 colloquial_paraphrase");
    expect(markdown).toContain("Top-1 hesitation_filler");
    expect(markdown).toContain("Top-1 code_switching_cross_lingual");
    expect(markdown).toContain("Top-1 adversarial_negative");
    expect(markdown).toContain("Top-1 en");
    expect(markdown).toContain("False-execution rate");
    expect(markdown).toContain("missing_target");
    expect(markdown).toContain("high_risk_confirmation");

    const json = formatAsrStressReportJson({
      seed: 42,
      sampleCount: 1000,
      binCount: 10,
      solvers: [],
    });
    expect(json.endsWith("\n")).toBe(true);
  });
});
