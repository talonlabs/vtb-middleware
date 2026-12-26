import type { DOMSnapshot, IntentIR, Locale, VoiceInput } from "@talonlabs/protocol";
import type { ExpectedOutcome, GenerateOptions, LanguageMode } from "./types.js";

export const ASR_NOISE_CATEGORIES = [
  "asr_punctuation_whitespace",
  "colloquial_paraphrase",
  "hesitation_filler",
  "code_switching_cross_lingual",
  "adversarial_negative",
] as const;

export type AsrNoiseCategory = (typeof ASR_NOISE_CATEGORIES)[number];

export const ASR_POSITIVE_NOISE_CATEGORIES = [
  "asr_punctuation_whitespace",
  "colloquial_paraphrase",
  "hesitation_filler",
  "code_switching_cross_lingual",
] as const;

export type AsrPositiveNoiseCategory = (typeof ASR_POSITIVE_NOISE_CATEGORIES)[number];

export const ASR_ADVERSARIAL_KINDS = [
  "missing_target",
  "duplicate_name_decoy",
  "unexecutable_target",
  "high_risk_confirmation",
] as const;

export type AsrAdversarialKind = (typeof ASR_ADVERSARIAL_KINDS)[number];

export interface AsrStressSample {
  id: string;
  seed: number;
  index: number;
  noiseCategory: AsrNoiseCategory;
  languageMode: LanguageMode;
  polarity: "positive" | "negative";
  adversarialKind: AsrAdversarialKind | null;
  crossLingual: boolean;
  voice: VoiceInput;
  snapshot: DOMSnapshot;
  expectedIntent: IntentIR;
  expected: ExpectedOutcome;
}

export type AsrStressGenerateOptions = GenerateOptions;

export interface AsrStressDatasetSummary {
  sampleCount: number;
  negativeCount: number;
  negativeRatio: number;
  crossLingualCount: number;
  byNoiseCategory: Record<AsrNoiseCategory, number>;
  byLanguage: Record<Locale, number>;
  byAdversarialKind: Record<AsrAdversarialKind, number>;
}
