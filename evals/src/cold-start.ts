import { generateColdStartDataset } from "@talonlabs/synth-gen";
import { createHeuristicBaselineSolver, createOracleBaselineSolver } from "./baselines.js";
import { createMatcherSolver } from "./matcher-solver.js";
import { evaluateSolver } from "./metrics.js";
import type { ColdStartEvalOptions, ColdStartEvalReport } from "./report.js";
import type { EvalSample } from "./types.js";

export async function runColdStartEval(options: ColdStartEvalOptions): Promise<ColdStartEvalReport> {
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(options.samples) || options.samples < 1) {
    throw new Error("samples must be a positive integer");
  }

  const binCount = options.binCount ?? 10;
  const dataset = generateColdStartDataset({
    seed: options.seed,
    count: options.samples,
  }) as EvalSample[];

  const solvers = [
    createOracleBaselineSolver(dataset),
    createHeuristicBaselineSolver(),
    createMatcherSolver(),
  ];

  const reports = [];
  for (const solver of solvers) {
    reports.push(await evaluateSolver({ dataset, solver, binCount }));
  }

  return {
    seed: options.seed,
    sampleCount: dataset.length,
    binCount,
    solvers: reports,
  };
}
