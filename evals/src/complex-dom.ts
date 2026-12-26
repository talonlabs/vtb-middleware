import { generateComplexDomDataset } from "@talonlabs/synth-gen";
import { createHeuristicBaselineSolver, createOracleBaselineSolver } from "./baselines.js";
import { evaluateComplexDomSolver } from "./complex-metrics.js";
import { createMatcherSolver } from "./matcher-solver.js";
import type { ComplexDomEvalOptions, ComplexDomEvalReport } from "./report.js";
import type { EvalSample } from "./types.js";

export async function runComplexDomEval(options: ComplexDomEvalOptions): Promise<ComplexDomEvalReport> {
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(options.samples) || options.samples < 1) {
    throw new Error("samples must be a positive integer");
  }

  const binCount = options.binCount ?? 10;
  const dataset = generateComplexDomDataset({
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
    reports.push(await evaluateComplexDomSolver({ dataset, solver, binCount }));
  }

  return {
    seed: options.seed,
    sampleCount: dataset.length,
    binCount,
    solvers: reports,
  };
}
