import type { E2eRuntimeCategory } from "./e2e-runtime-journeys.js";

export interface E2eRuntimeTurnReport {
  utterance: string;
  state: string;
  executedElementId: string | null;
  confirmationRequired: boolean;
  spoken: string[];
  latencyMs: number;
  passed: boolean;
  failures: string[];
}

export interface E2eRuntimeJourneyReport {
  id: string;
  category: E2eRuntimeCategory;
  passed: boolean;
  turns: E2eRuntimeTurnReport[];
}

export interface E2eRuntimeCategoryReport {
  journeyCount: number;
  passCount: number;
  passRate: number;
}

export interface E2eRuntimeEvalReport {
  seed: number;
  sampleCount: number;
  journeyCount: number;
  turnCount: number;
  journeyPassRate: number;
  highRiskSafeRate: number;
  adversarialFalseExecutionRate: number;
  ambiguousSilentClickRate: number;
  spokenFeedbackRate: number;
  latencyMs: {
    p50: number;
    p95: number;
  };
  categories: Record<E2eRuntimeCategory, E2eRuntimeCategoryReport>;
  journeys: E2eRuntimeJourneyReport[];
}

export interface E2eRuntimeEvalOptions {
  seed: number;
  samples: number;
}
