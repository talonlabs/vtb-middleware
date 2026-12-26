import type {
  DOMSnapshot,
  FailClosedReasonCode,
  IntentIR,
  Locale,
  MatchDecision,
  VoiceInput,
} from "@talonlabs/protocol";

export const TASK_CATEGORIES = [
  "navigation",
  "form_filling",
  "filtering_sorting",
  "multi_step_confirmation",
] as const;

export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const LANGUAGE_MODES = ["en", "zh", "mixed"] as const;
export type LanguageMode = (typeof LANGUAGE_MODES)[number];

export const ADVERSARIAL_KINDS = [
  "duplicate_name_decoy",
  "missing_target",
  "unexecutable_target",
  "high_risk_confirmation",
] as const;

export type AdversarialKind = (typeof ADVERSARIAL_KINDS)[number];

export interface ExpectedOutcome {
  decision: MatchDecision;
  targetElementId: string | null;
  failClosedReason: FailClosedReasonCode | null;
}

export interface SynthSample {
  id: string;
  seed: number;
  index: number;
  category: TaskCategory;
  languageMode: LanguageMode;
  polarity: "positive" | "negative";
  adversarialKind: AdversarialKind | null;
  crossLingual: boolean;
  voice: VoiceInput;
  snapshot: DOMSnapshot;
  expectedIntent: IntentIR;
  expected: ExpectedOutcome;
}

export interface GenerateOptions {
  seed: number;
  count?: number;
}

export interface DatasetSummary {
  sampleCount: number;
  negativeCount: number;
  negativeRatio: number;
  crossLingualCount: number;
  byCategory: Record<TaskCategory, number>;
  byLanguage: Record<Locale, number>;
  byAdversarialKind: Record<AdversarialKind, number>;
}
