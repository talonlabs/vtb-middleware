import { describe, expect, it } from "vitest";
import {
  generateComplexDomDataset,
  summarizeComplexDomDataset,
} from "../../tools/synth-gen/src/index.ts";
import { parseComplexDomCliArgs, runComplexDomCli } from "../src/complex-dom-cli.ts";
import { runComplexDomEval } from "../src/complex-dom.ts";
import { formatComplexDomReportJson, formatComplexDomReportMarkdown } from "../src/format.ts";
import { evaluateComplexDomGates } from "../src/gates.ts";
import type { ComplexDomEvalReport } from "../src/report.ts";

function stripLatency(report: ComplexDomEvalReport): unknown {
  return {
    ...report,
    solvers: report.solvers.map((solver) => ({
      ...solver,
      latencyMs: { p50: 0, p95: 0 },
    })),
  };
}

describe("complex DOM dataset contract", () => {
  it("meets coverage gates used by the complex-dom harness", () => {
    const dataset = generateComplexDomDataset({ seed: 2026 });
    const summary = summarizeComplexDomDataset(dataset);

    expect(dataset.length).toBeGreaterThanOrEqual(600);
    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);
    expect(summary.byLanguage.en).toBeGreaterThan(0);
    expect(summary.byLanguage.zh).toBeGreaterThan(0);
    expect(summary.byLanguage.mixed).toBeGreaterThan(0);
    expect(summary.crossLingualCount).toBeGreaterThan(0);
    expect(Object.keys(summary.byScenario)).toEqual(
      expect.arrayContaining([
        "dynamic_data_table",
        "modal_dialog_occlusion",
        "multi_step_wizard",
        "iframe_shadow_boundary",
        "hidden_decoy",
      ]),
    );
  });
});

describe("complex-dom eval CLI", () => {
  it("parses seed, samples, format, and check-gates flags", () => {
    expect(
      parseComplexDomCliArgs(["--seed", "42", "--samples", "600", "--format", "json", "--check-gates"]),
    ).toEqual({
      seed: 42,
      samples: 600,
      format: "json",
      checkGates: true,
    });
  });

  it("defaults to seed 42, 600 samples, markdown, and gates off", () => {
    expect(parseComplexDomCliArgs([])).toEqual({
      seed: 42,
      samples: 600,
      format: "markdown",
      checkGates: false,
    });
  });

  it("rejects an unknown format", () => {
    expect(() => parseComplexDomCliArgs(["--format", "yaml"])).toThrow(/--format/);
  });

  it("evaluates oracle, heuristic, and matcher solvers with scenario slices", async () => {
    const report = await runComplexDomEval({ seed: 42, samples: 60 });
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
    expect(oracle?.scenarioAccuracy.dynamic_data_table).toBe(1);
    expect(oracle?.scenarioAccuracy.modal_dialog_occlusion).toBe(1);
    expect(oracle?.scenarioAccuracy.multi_step_wizard).toBe(1);
    expect(oracle?.scenarioAccuracy.iframe_shadow_boundary).toBe(1);
    expect(oracle?.scenarioAccuracy.hidden_decoy).toBe(1);
    expect(oracle?.negativeBreakdown.ambiguous_row.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.occluded_only.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.disabled_only.sampleCount).toBeGreaterThan(0);
    expect(oracle?.negativeBreakdown.high_risk_delete.sampleCount).toBeGreaterThan(0);

    for (const solver of report.solvers) {
      expect(solver.ece.ece).toBeGreaterThanOrEqual(0);
      expect(solver.latencyMs.p50).toBeGreaterThanOrEqual(0);
      expect(solver.latencyMs.p95).toBeGreaterThanOrEqual(solver.latencyMs.p50);
      expect(solver.falseExecutionRate).toBe(0);
    }
  });

  it("is deterministic for the same seed aside from measured latency", async () => {
    const first = await runComplexDomEval({ seed: 7, samples: 60 });
    const second = await runComplexDomEval({ seed: 7, samples: 60 });
    expect(stripLatency(first)).toEqual(stripLatency(second));
  });

  it("writes JSON to stdout and exits 0 when gates pass", async () => {
    let stdout = "";
    let stderr = "";
    const code = await runComplexDomCli(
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
    const parsed = JSON.parse(stdout) as ComplexDomEvalReport;
    expect(parsed.sampleCount).toBe(60);
    expect(parsed.solvers).toHaveLength(3);
  });

  it("exits non-zero when --check-gates sees a false execution", async () => {
    let stdout = "";
    let stderr = "";
    const failing: ComplexDomEvalReport = {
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
          scenarioAccuracy: {
            dynamic_data_table: 0,
            modal_dialog_occlusion: 0,
            multi_step_wizard: 0,
            iframe_shadow_boundary: 0,
            hidden_decoy: 0,
          },
          falseExecutionRate: 1,
          ece: { ece: 0, binCount: 10, sampleCount: 1, bins: [] },
          latencyMs: { p50: 1, p95: 1 },
          negativeBreakdown: {
            ambiguous_row: {
              sampleCount: 1,
              top1MatchAccuracy: 0,
              falseExecutionCount: 1,
              falseExecutionRate: 1,
              decisions: { execute: 1, confirm: 0, reject: 0 },
            },
            occluded_only: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
            disabled_only: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
            high_risk_delete: {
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

    const code = await runComplexDomCli(["--format", "json", "--check-gates"], {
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
      runComplexDomEval: async () => failing,
    });

    expect(code).toBe(1);
    expect(stdout).toContain("\"falseExecutionRate\": 1");
    expect(stderr).toContain("falseExecutionRate");
  });
});

describe("complex-dom threshold gates and formatter", () => {
  it("passes when every solver has a zero false-execution rate", () => {
    const result = evaluateComplexDomGates({
      seed: 1,
      sampleCount: 10,
      binCount: 10,
      solvers: [
        {
          solverName: "oracle-baseline",
          sampleCount: 10,
          top1MatchAccuracy: { overall: 1, en: 1, zh: 1, mixed: 1, crossLingual: 1 },
          scenarioAccuracy: {
            dynamic_data_table: 1,
            modal_dialog_occlusion: 1,
            multi_step_wizard: 1,
            iframe_shadow_boundary: 1,
            hidden_decoy: 1,
          },
          falseExecutionRate: 0,
          ece: { ece: 0.1, binCount: 10, sampleCount: 10, bins: [] },
          latencyMs: { p50: 1, p95: 2 },
          negativeBreakdown: {
            ambiguous_row: {
              sampleCount: 1,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 1 },
            },
            occluded_only: {
              sampleCount: 1,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 1 },
            },
            disabled_only: {
              sampleCount: 1,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 1 },
            },
            high_risk_delete: {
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
    const result = evaluateComplexDomGates({
      seed: 1,
      sampleCount: 10,
      binCount: 10,
      solvers: [
        {
          solverName: "@talonlabs/matcher",
          sampleCount: 10,
          top1MatchAccuracy: { overall: 0.5, en: 0.5, zh: 0.5, mixed: 0.5, crossLingual: 0.5 },
          scenarioAccuracy: {
            dynamic_data_table: 0.5,
            modal_dialog_occlusion: 0.5,
            multi_step_wizard: 0.5,
            iframe_shadow_boundary: 0.5,
            hidden_decoy: 0.5,
          },
          falseExecutionRate: 0.05,
          ece: { ece: 0.2, binCount: 10, sampleCount: 10, bins: [] },
          latencyMs: { p50: 1, p95: 2 },
          negativeBreakdown: {
            ambiguous_row: {
              sampleCount: 1,
              top1MatchAccuracy: 0,
              falseExecutionCount: 1,
              falseExecutionRate: 1,
              decisions: { execute: 1, confirm: 0, reject: 0 },
            },
            occluded_only: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
            disabled_only: {
              sampleCount: 0,
              top1MatchAccuracy: 0,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 0 },
            },
            high_risk_delete: {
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

  it("renders Markdown with scenario slices, locale slices, ECE, and latency", () => {
    const markdown = formatComplexDomReportMarkdown({
      seed: 42,
      sampleCount: 600,
      binCount: 10,
      solvers: [
        {
          solverName: "oracle-baseline",
          sampleCount: 600,
          top1MatchAccuracy: { overall: 1, en: 1, zh: 1, mixed: 1, crossLingual: 1 },
          scenarioAccuracy: {
            dynamic_data_table: 1,
            modal_dialog_occlusion: 1,
            multi_step_wizard: 1,
            iframe_shadow_boundary: 1,
            hidden_decoy: 1,
          },
          falseExecutionRate: 0,
          ece: { ece: 0.12, binCount: 10, sampleCount: 600, bins: [] },
          latencyMs: { p50: 0.2, p95: 0.5 },
          negativeBreakdown: {
            ambiguous_row: {
              sampleCount: 30,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 30 },
            },
            occluded_only: {
              sampleCount: 30,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 30 },
            },
            disabled_only: {
              sampleCount: 30,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 0, reject: 30 },
            },
            high_risk_delete: {
              sampleCount: 30,
              top1MatchAccuracy: 1,
              falseExecutionCount: 0,
              falseExecutionRate: 0,
              decisions: { execute: 0, confirm: 30, reject: 0 },
            },
          },
          confusionMatrix: {
            execute: { execute: 480, confirm: 0, reject: 0 },
            confirm: { execute: 0, confirm: 30, reject: 0 },
            reject: { execute: 0, confirm: 0, reject: 90 },
          },
        },
      ],
    });

    expect(markdown).toContain("# Complex DOM evaluation");
    expect(markdown).toContain("Top-1 dynamic_data_table");
    expect(markdown).toContain("Top-1 modal_dialog_occlusion");
    expect(markdown).toContain("Top-1 multi_step_wizard");
    expect(markdown).toContain("Top-1 iframe_shadow_boundary");
    expect(markdown).toContain("Top-1 hidden_decoy");
    expect(markdown).toContain("Top-1 en");
    expect(markdown).toContain("False-execution rate");
    expect(markdown).toContain("ambiguous_row");
    expect(markdown).toContain("high_risk_delete");

    const json = formatComplexDomReportJson({
      seed: 42,
      sampleCount: 600,
      binCount: 10,
      solvers: [],
    });
    expect(json.endsWith("\n")).toBe(true);
  });
});
