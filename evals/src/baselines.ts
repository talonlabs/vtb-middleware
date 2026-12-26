import { hashString } from "./hash.js";
import type { CandidateSolver, EvalSample, SolverInput, SolverOutput } from "./types.js";

function simulatedLatencyMs(utteranceId: string, salt: number): number {
  return 8 + (hashString(`${utteranceId}:${salt}`) % 40);
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function matchingElements(input: SolverInput) {
  const needle = normalize(input.intent.target?.nameHint ?? input.intent.target?.normalized ?? "");
  if (needle.length === 0) {
    return [];
  }
  return input.snapshot.elements.filter((element) => {
    const name = normalize(element.accessibleName);
    const text = normalize(element.text);
    return name === needle || text === needle || name.includes(needle) || needle.includes(name);
  });
}

export function createOracleBaselineSolver(dataset: readonly EvalSample[]): CandidateSolver {
  const byUtterance = new Map(dataset.map((sample) => [sample.voice.utteranceId, sample]));
  return {
    name: "oracle-baseline",
    solve(input: SolverInput): SolverOutput {
      const sample = byUtterance.get(input.voice.utteranceId);
      if (!sample) {
        return {
          decision: "reject",
          selectedElementId: null,
          confidence: 0,
          failClosedReason: "NO_CANDIDATE",
          latencyMs: simulatedLatencyMs(input.voice.utteranceId, 1),
        };
      }
      return {
        decision: sample.expected.decision,
        selectedElementId: sample.expected.targetElementId,
        confidence: sample.expected.decision === "execute" ? 0.97 : 0.2,
        failClosedReason: sample.expected.failClosedReason,
        latencyMs: simulatedLatencyMs(input.voice.utteranceId, 1),
      };
    },
  };
}

export function createHeuristicBaselineSolver(): CandidateSolver {
  return {
    name: "heuristic-baseline",
    solve(input: SolverInput): SolverOutput {
      const latencyMs = simulatedLatencyMs(input.voice.utteranceId, 2);
      if (input.intent.safety.requiresConfirmation || input.intent.safety.riskLevel === "high" || input.intent.safety.riskLevel === "critical") {
        const matches = matchingElements(input).filter((element) => element.visible && element.enabled);
        return {
          decision: "confirm",
          selectedElementId: matches[0]?.elementId ?? null,
          confidence: 0.62,
          failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
          latencyMs,
        };
      }

      const matches = matchingElements(input);
      if (matches.length === 0) {
        return {
          decision: "reject",
          selectedElementId: null,
          confidence: 0.12,
          failClosedReason: "NO_CANDIDATE",
          latencyMs,
        };
      }
      if (matches.length > 1 || matches.some((element) => element.duplicateName.ambiguous)) {
        return {
          decision: "reject",
          selectedElementId: null,
          confidence: 0.18,
          failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
          latencyMs,
        };
      }

      const selected = matches[0];
      if (!selected || !selected.visible || !selected.enabled) {
        return {
          decision: "reject",
          selectedElementId: null,
          confidence: 0.22,
          failClosedReason: "SAFETY_POLICY_BLOCK",
          latencyMs,
        };
      }

      const exact = normalize(selected.accessibleName) === normalize(input.intent.target?.nameHint ?? "");
      return {
        decision: "execute",
        selectedElementId: selected.elementId,
        confidence: exact ? 0.91 : 0.74,
        failClosedReason: null,
        latencyMs,
      };
    },
  };
}
