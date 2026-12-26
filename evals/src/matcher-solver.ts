import { matchIntent } from "@talonlabs/matcher";
import type { CandidateSolver, SolverInput, SolverOutput } from "./types.js";

export function createMatcherSolver(): CandidateSolver {
  return {
    name: "@talonlabs/matcher",
    solve(input: SolverInput): SolverOutput {
      const started = performance.now();
      const envelope = matchIntent(input.intent, input.snapshot);
      return {
        decision: envelope.decision,
        selectedElementId: envelope.selectedCandidate?.elementId ?? null,
        confidence: envelope.calibratedScore,
        failClosedReason: envelope.failClosedReason,
        latencyMs: performance.now() - started,
      };
    },
  };
}
