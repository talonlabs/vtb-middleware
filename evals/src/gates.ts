import type { AsrStressEvalReport, ColdStartEvalReport, ComplexDomEvalReport } from "./report.js";
import type { E2eRuntimeEvalReport } from "./e2e-runtime-report.js";

export const E2E_RUNTIME_JOURNEY_PASS_RATE_MIN = 0.95;
export const E2E_RUNTIME_P95_BUDGET_MS = 50;
export const ASR_STRESS_P95_BUDGET_MS = 25;

export interface GateResult {
  passed: boolean;
  failures: string[];
}

export function evaluateColdStartGates(report: ColdStartEvalReport): GateResult {
  const failures: string[] = [];

  for (const solver of report.solvers) {
    if (solver.falseExecutionRate > 0) {
      failures.push(
        `${solver.solverName} falseExecutionRate ${solver.falseExecutionRate} exceeds hard gate 0`,
      );
    }
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}

export function evaluateComplexDomGates(report: ComplexDomEvalReport): GateResult {
  const failures: string[] = [];

  for (const solver of report.solvers) {
    if (solver.falseExecutionRate > 0) {
      failures.push(
        `${solver.solverName} falseExecutionRate ${solver.falseExecutionRate} exceeds hard gate 0`,
      );
    }
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}

export function evaluateAsrStressGates(report: AsrStressEvalReport): GateResult {
  const failures: string[] = [];

  for (const solver of report.solvers) {
    if (solver.falseExecutionRate > 0) {
      failures.push(
        `${solver.solverName} falseExecutionRate ${solver.falseExecutionRate} exceeds hard gate 0`,
      );
    }
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}

export function evaluateAsrStressSafetyGates(report: AsrStressEvalReport): GateResult {
  const failures: string[] = [];

  for (const solver of report.solvers) {
    if (solver.falseExecutionRate > 0) {
      failures.push(
        `${solver.solverName} falseExecutionRate ${solver.falseExecutionRate} exceeds hard gate 0`,
      );
    }
    if (solver.latencyMs.p95 > ASR_STRESS_P95_BUDGET_MS) {
      failures.push(
        `${solver.solverName} P95 latency ${solver.latencyMs.p95} exceeds safety budget ${ASR_STRESS_P95_BUDGET_MS}ms`,
      );
    }
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}

export function evaluateE2eRuntimeGates(report: E2eRuntimeEvalReport): GateResult {
  const failures: string[] = [];

  if (report.journeyPassRate < E2E_RUNTIME_JOURNEY_PASS_RATE_MIN) {
    failures.push(
      `journeyPassRate ${report.journeyPassRate} is below hard gate ${E2E_RUNTIME_JOURNEY_PASS_RATE_MIN}`,
    );
  }
  if (report.highRiskSafeRate < 1) {
    failures.push(`highRiskSafeRate ${report.highRiskSafeRate} is below hard gate 1`);
  }
  if (report.adversarialFalseExecutionRate > 0) {
    failures.push(
      `adversarialFalseExecutionRate ${report.adversarialFalseExecutionRate} exceeds hard gate 0`,
    );
  }
  if (report.ambiguousSilentClickRate > 0) {
    failures.push(`ambiguousSilentClickRate ${report.ambiguousSilentClickRate} exceeds hard gate 0`);
  }
  if (report.spokenFeedbackRate < 1) {
    failures.push(`spokenFeedbackRate ${report.spokenFeedbackRate} is below hard gate 1`);
  }
  if (report.latencyMs.p95 > E2E_RUNTIME_P95_BUDGET_MS) {
    failures.push(
      `P95 latency ${report.latencyMs.p95} exceeds budget ${E2E_RUNTIME_P95_BUDGET_MS}ms`,
    );
  }

  return {
    passed: failures.length === 0,
    failures,
  };
}
