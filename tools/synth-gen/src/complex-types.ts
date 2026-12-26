import type { Locale } from "@talonlabs/protocol";
import type { ExpectedOutcome, GenerateOptions, LanguageMode } from "./types.js";
import type { DOMSnapshot, IntentIR, VoiceInput } from "@talonlabs/protocol";

export const COMPLEX_DOM_SCENARIOS = [
  "dynamic_data_table",
  "modal_dialog_occlusion",
  "multi_step_wizard",
  "iframe_shadow_boundary",
  "hidden_decoy",
] as const;

export type ComplexDomScenario = (typeof COMPLEX_DOM_SCENARIOS)[number];

export const COMPLEX_ADVERSARIAL_KINDS = [
  "ambiguous_row",
  "occluded_only",
  "disabled_only",
  "high_risk_delete",
] as const;

export type ComplexAdversarialKind = (typeof COMPLEX_ADVERSARIAL_KINDS)[number];

export interface ComplexDomSample {
  id: string;
  seed: number;
  index: number;
  scenario: ComplexDomScenario;
  languageMode: LanguageMode;
  polarity: "positive" | "negative";
  adversarialKind: ComplexAdversarialKind | null;
  crossLingual: boolean;
  voice: VoiceInput;
  snapshot: DOMSnapshot;
  expectedIntent: IntentIR;
  expected: ExpectedOutcome;
}

export type ComplexDomGenerateOptions = GenerateOptions;

export interface ComplexDomDatasetSummary {
  sampleCount: number;
  negativeCount: number;
  negativeRatio: number;
  crossLingualCount: number;
  byScenario: Record<ComplexDomScenario, number>;
  byLanguage: Record<Locale, number>;
  byAdversarialKind: Record<ComplexAdversarialKind, number>;
}
