export { createHeuristicBaselineSolver, createOracleBaselineSolver } from "./baselines.js";
export { runColdStartEval } from "./cold-start.js";
export { runComplexDomEval } from "./complex-dom.js";
export { runAsrStressEval } from "./asr-stress.js";
export { runE2eRuntimeEval } from "./e2e-runtime.js";
export { parseE2eRuntimeCliArgs, runE2eRuntimeCli } from "./e2e-runtime-cli.js";
export { parseComplexDomCliArgs, runComplexDomCli } from "./complex-dom-cli.js";
export { parseAsrStressCliArgs, runAsrStressCli } from "./asr-stress-cli.js";
export { parseEvalCliArgs, runEvalCli } from "./cli.js";
export { computeExpectedCalibrationError, type CalibrationPoint, type EceOptions, type EceResult } from "./ece.js";
export {
  formatColdStartReportJson,
  formatColdStartReportMarkdown,
  formatComplexDomReportJson,
  formatComplexDomReportMarkdown,
  formatAsrStressReportJson,
  formatAsrStressReportMarkdown,
  formatE2eRuntimeReportJson,
  formatE2eRuntimeReportMarkdown,
} from "./format.js";
export {
  evaluateColdStartGates,
  evaluateComplexDomGates,
  evaluateAsrStressGates,
  evaluateAsrStressSafetyGates,
  evaluateE2eRuntimeGates,
  type GateResult,
} from "./gates.js";
export { runBlackBoxEval } from "./harness.js";
export { createMatcherSolver } from "./matcher-solver.js";
export { evaluateSolver } from "./metrics.js";
export { percentile } from "./percentiles.js";
export type {
  AsrCategoryAccuracy,
  AsrNoiseCategory,
  AsrStressEvalOptions,
  AsrStressEvalReport,
  AsrStressSolverEvalReport,
  ColdStartEvalOptions,
  ColdStartEvalReport,
  ComplexDomEvalOptions,
  ComplexDomEvalReport,
  ComplexDomSolverEvalReport,
  ComplexNegativeCategory,
  ComplexScenario,
  ConfusionMatrix,
  DecisionCounts,
  NegativeCategory,
  NegativeCategoryBreakdown,
  ScenarioAccuracy,
  SolverEvalReport,
} from "./report.js";
export type {
  E2eRuntimeEvalOptions,
  E2eRuntimeEvalReport,
  E2eRuntimeJourneyReport,
  E2eRuntimeTurnReport,
} from "./e2e-runtime-report.js";
export type {
  CandidateSolver,
  EvalExpectedOutcome,
  EvalReport,
  EvalSample,
  RunEvalOptions,
  SliceAccuracy,
  SolverInput,
  SolverOutput,
} from "./types.js";

export const PACKAGE_STATUS = "ready" as const;
export const PACKAGE_NAME = "@talonlabs/evals" as const;
