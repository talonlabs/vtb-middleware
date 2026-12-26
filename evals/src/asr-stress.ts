import { generateAsrStressDataset } from "@talonlabs/synth-gen";
import { evaluateAsrStressSolver } from "./asr-metrics.js";
import { createHeuristicBaselineSolver, createOracleBaselineSolver } from "./baselines.js";
import { createMatcherSolver } from "./matcher-solver.js";
import type { AsrStressEvalOptions, AsrStressEvalReport } from "./report.js";
import type { EvalSample } from "./types.js";

export async function runAsrStressEval(options: AsrStressEvalOptions): Promise<AsrStressEvalReport> {
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(options.samples) || options.samples < 1) {
    throw new Error("samples must be a positive integer");
  }

  const binCount = options.binCount ?? 10;
  const dataset = generateAsrStressDataset({
    seed: options.seed,
    count: options.samples,
  });

  const solvers = [
    createOracleBaselineSolver(dataset as EvalSample[]),
    createHeuristicBaselineSolver(),
    createMatcherSolver(),
  ];

  const reports = [];
  for (const solver of solvers) {
    reports.push(await evaluateAsrStressSolver({ dataset, solver, binCount }));
  }

  return {
    seed: options.seed,
    sampleCount: dataset.length,
    binCount,
    solvers: reports,
  };
}
