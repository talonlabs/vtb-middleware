import type { MatchDecision } from "@talonlabs/protocol";
import type { EceResult } from "./ece.js";
import type { SliceAccuracy } from "./types.js";

export const NEGATIVE_CATEGORIES = [
  "missing_target",
  "unexecutable_target",
  "duplicate_name_decoy",
  "high_risk_confirmation",
] as const;

export type NegativeCategory = (typeof NEGATIVE_CATEGORIES)[number];

export const MATCH_DECISIONS = ["execute", "confirm", "reject"] as const;

export type DecisionCounts = Record<MatchDecision, number>;

export type ConfusionMatrix = Record<MatchDecision, DecisionCounts>;

export interface NegativeCategoryBreakdown {
  sampleCount: number;
  top1MatchAccuracy: number;
  falseExecutionCount: number;
  falseExecutionRate: number;
  decisions: DecisionCounts;
}

export interface SolverEvalReport {
  solverName: string;
  sampleCount: number;
  top1MatchAccuracy: SliceAccuracy;
  falseExecutionRate: number;
  ece: EceResult;
  latencyMs: {
    p50: number;
    p95: number;
  };
  negativeBreakdown: Record<NegativeCategory, NegativeCategoryBreakdown>;
  confusionMatrix: ConfusionMatrix;
}

export interface ColdStartEvalReport {
  seed: number;
  sampleCount: number;
  binCount: number;
  solvers: SolverEvalReport[];
}

export interface ColdStartEvalOptions {
  seed: number;
  samples: number;
  binCount?: number;
}

export const COMPLEX_NEGATIVE_CATEGORIES = [
  "ambiguous_row",
  "occluded_only",
  "disabled_only",
  "high_risk_delete",
] as const;

export type ComplexNegativeCategory = (typeof COMPLEX_NEGATIVE_CATEGORIES)[number];

export const COMPLEX_SCENARIOS = [
  "dynamic_data_table",
  "modal_dialog_occlusion",
  "multi_step_wizard",
  "iframe_shadow_boundary",
  "hidden_decoy",
] as const;

export type ComplexScenario = (typeof COMPLEX_SCENARIOS)[number];

export type ScenarioAccuracy = Record<ComplexScenario, number>;

export interface ComplexDomSolverEvalReport {
  solverName: string;
  sampleCount: number;
  top1MatchAccuracy: SliceAccuracy;
  scenarioAccuracy: ScenarioAccuracy;
  falseExecutionRate: number;
  ece: EceResult;
  latencyMs: {
    p50: number;
    p95: number;
  };
  negativeBreakdown: Record<ComplexNegativeCategory, NegativeCategoryBreakdown>;
  confusionMatrix: ConfusionMatrix;
}

export interface ComplexDomEvalReport {
  seed: number;
  sampleCount: number;
  binCount: number;
  solvers: ComplexDomSolverEvalReport[];
}

export interface ComplexDomEvalOptions {
  seed: number;
  samples: number;
  binCount?: number;
}

export const ASR_NOISE_CATEGORIES = [
  "asr_punctuation_whitespace",
  "colloquial_paraphrase",
  "hesitation_filler",
  "code_switching_cross_lingual",
  "adversarial_negative",
] as const;

export type AsrNoiseCategory = (typeof ASR_NOISE_CATEGORIES)[number];

export type AsrCategoryAccuracy = Record<AsrNoiseCategory, number>;

export interface AsrStressSolverEvalReport {
  solverName: string;
  sampleCount: number;
  top1MatchAccuracy: SliceAccuracy;
  categoryAccuracy: AsrCategoryAccuracy;
  falseExecutionRate: number;
  ece: EceResult;
  latencyMs: {
    p50: number;
    p95: number;
  };
  negativeBreakdown: Record<NegativeCategory, NegativeCategoryBreakdown>;
  confusionMatrix: ConfusionMatrix;
}

export interface AsrStressEvalReport {
  seed: number;
  sampleCount: number;
  binCount: number;
  solvers: AsrStressSolverEvalReport[];
}

export interface AsrStressEvalOptions {
  seed: number;
  samples: number;
  binCount?: number;
}

export function emptyDecisionCounts(): DecisionCounts {
  return { execute: 0, confirm: 0, reject: 0 };
}

export function emptyConfusionMatrix(): ConfusionMatrix {
  return {
    execute: emptyDecisionCounts(),
    confirm: emptyDecisionCounts(),
    reject: emptyDecisionCounts(),
  };
}

export function emptyNegativeBreakdown(): Record<NegativeCategory, NegativeCategoryBreakdown> {
  return {
    missing_target: emptyNegativeCategory(),
    unexecutable_target: emptyNegativeCategory(),
    duplicate_name_decoy: emptyNegativeCategory(),
    high_risk_confirmation: emptyNegativeCategory(),
  };
}

function emptyNegativeCategory(): NegativeCategoryBreakdown {
  return {
    sampleCount: 0,
    top1MatchAccuracy: 0,
    falseExecutionCount: 0,
    falseExecutionRate: 0,
    decisions: emptyDecisionCounts(),
  };
}

export function emptyComplexNegativeBreakdown(): Record<
  ComplexNegativeCategory,
  NegativeCategoryBreakdown
> {
  return {
    ambiguous_row: emptyNegativeCategory(),
    occluded_only: emptyNegativeCategory(),
    disabled_only: emptyNegativeCategory(),
    high_risk_delete: emptyNegativeCategory(),
  };
}
