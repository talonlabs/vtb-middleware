import type {
  DOMSnapshot,
  FailClosedReasonCode,
  IntentIR,
  Locale,
  MatchDecision,
  VoiceInput,
} from "@talonlabs/protocol";
import type { EceResult } from "./ece.js";

export interface EvalExpectedOutcome {
  decision: MatchDecision;
  targetElementId: string | null;
  failClosedReason: FailClosedReasonCode | null;
}

export interface EvalSample {
  id: string;
  languageMode: Locale;
  polarity: "positive" | "negative";
  adversarialKind: string | null;
  crossLingual: boolean;
  voice: VoiceInput;
  snapshot: DOMSnapshot;
  expectedIntent: IntentIR;
  expected: EvalExpectedOutcome;
}

export interface SolverInput {
  voice: VoiceInput;
  snapshot: DOMSnapshot;
  intent: IntentIR;
}

export interface SolverOutput {
  decision: MatchDecision;
  selectedElementId: string | null;
  confidence: number;
  failClosedReason: FailClosedReasonCode | null;
  latencyMs: number;
}

export interface CandidateSolver {
  readonly name: string;
  solve(input: SolverInput): SolverOutput | Promise<SolverOutput>;
}

export interface SliceAccuracy {
  overall: number;
  en: number;
  zh: number;
  mixed: number;
  crossLingual: number;
}

export interface EvalReport {
  solverName: string;
  sampleCount: number;
  top1MatchAccuracy: SliceAccuracy;
  falseExecutionRate: number;
  ece: EceResult;
  latencyMs: {
    p50: number;
    p95: number;
  };
}

export interface RunEvalOptions {
  dataset: readonly EvalSample[];
  solver: CandidateSolver;
  binCount?: number;
}
