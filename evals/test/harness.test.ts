import { describe, expect, it } from "vitest";
import { generateColdStartDataset, summarizeDataset } from "../../tools/synth-gen/src/index.ts";
import {
  createHeuristicBaselineSolver,
  createOracleBaselineSolver,
  percentile,
  runBlackBoxEval,
} from "../src/index.ts";

describe("T-14 black-box replay and calibration harness", () => {
  it("scores the oracle baseline with perfect accuracy and zero false execution", async () => {
    const dataset = generateColdStartDataset({ seed: 42, count: 600 });
    const report = await runBlackBoxEval({
      dataset,
      solver: createOracleBaselineSolver(dataset),
      binCount: 10,
    });

    expect(report.sampleCount).toBe(600);
    expect(report.top1MatchAccuracy.overall).toBe(1);
    expect(report.top1MatchAccuracy.en).toBe(1);
    expect(report.top1MatchAccuracy.zh).toBe(1);
    expect(report.top1MatchAccuracy.mixed).toBe(1);
    expect(report.top1MatchAccuracy.crossLingual).toBe(1);
    expect(report.falseExecutionRate).toBe(0);
    expect(report.ece.ece).toBeGreaterThanOrEqual(0);
    expect(report.latencyMs.p50).toBeGreaterThanOrEqual(0);
    expect(report.latencyMs.p95).toBeGreaterThanOrEqual(report.latencyMs.p50);
  });

  it("reports language slices, false-execution, ECE, and latency for the heuristic baseline", async () => {
    const dataset = generateColdStartDataset({ seed: 5, count: 600 });
    const summary = summarizeDataset(dataset);
    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);

    const report = await runBlackBoxEval({
      dataset,
      solver: createHeuristicBaselineSolver(),
      binCount: 8,
    });

    expect(report.sampleCount).toBe(dataset.length);
    expect(report.top1MatchAccuracy.overall).toBeGreaterThanOrEqual(0);
    expect(report.top1MatchAccuracy.overall).toBeLessThanOrEqual(1);
    expect(report.top1MatchAccuracy.en).toBeGreaterThanOrEqual(0);
    expect(report.top1MatchAccuracy.zh).toBeGreaterThanOrEqual(0);
    expect(report.top1MatchAccuracy.mixed).toBeGreaterThanOrEqual(0);
    expect(report.top1MatchAccuracy.crossLingual).toBeGreaterThanOrEqual(0);
    expect(report.falseExecutionRate).toBeGreaterThanOrEqual(0);
    expect(report.falseExecutionRate).toBeLessThanOrEqual(1);
    expect(report.ece.binCount).toBe(8);
    expect(report.ece.ece).toBeGreaterThanOrEqual(0);
    expect(report.ece.ece).toBeLessThanOrEqual(1);
    expect(report.latencyMs.p50).toBeGreaterThan(0);
    expect(report.latencyMs.p95).toBeGreaterThanOrEqual(report.latencyMs.p50);
  });

  it("computes nearest-rank latency percentiles", () => {
    const values = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(100);
  });
});
