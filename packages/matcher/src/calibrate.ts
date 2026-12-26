import type { FailClosedReasonCode, MatchDecision } from "@talonlabs/protocol";

export type CalibrationMethod = "identity" | "temperature" | "platt";

export interface CalibrationParams {
  method: CalibrationMethod;
  temperature?: number;
  plattA?: number;
  plattB?: number;
}

export interface DecisionCalibrationInput {
  decision: MatchDecision;
  failClosedReason: FailClosedReasonCode | null;
  matchScore: number;
  margin: number;
  highRisk?: boolean;
}

export const DEFAULT_CALIBRATION: CalibrationParams = {
  method: "temperature",
  temperature: 1,
};

function clamp01(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function logit(probability: number): number {
  const clipped = Math.min(1 - 1e-6, Math.max(1e-6, probability));
  return Math.log(clipped / (1 - clipped));
}

function sigmoid(value: number): number {
  if (value >= 20) {
    return 1;
  }
  if (value <= -20) {
    return 0;
  }
  return 1 / (1 + Math.exp(-value));
}

function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * clamp01(t);
}

/**
 * Convert a raw matcher score in [0, 1] into a calibrated confidence.
 * Temperature scaling and Platt scaling are both supported for Phase 2 ECE tuning.
 * Ranking and fail-closed thresholds continue to use this match-quality map.
 */
export function calibrateScore(
  rawScore: number,
  params: CalibrationParams = DEFAULT_CALIBRATION,
): number {
  const raw = clamp01(rawScore);
  if (params.method === "identity") {
    return raw;
  }
  if (params.method === "platt") {
    const a = params.plattA ?? 1;
    const b = params.plattB ?? 0;
    return clamp01(sigmoid(a * logit(raw) + b));
  }
  const temperature = params.temperature ?? 1;
  if (temperature <= 0) {
    throw new Error("temperature must be greater than 0");
  }
  return clamp01(sigmoid(logit(raw) / temperature));
}

/**
 * Convert a policy decision plus match evidence into P(Top-1 correct).
 * Execute, confirm, and reject use separate monotonic maps so a weak match
 * that correctly fail-closes is not reported as low decision reliability.
 */
export function calibrateDecisionConfidence(input: DecisionCalibrationInput): number {
  const matchScore = clamp01(input.matchScore);
  const margin = clamp01(input.margin);

  if (input.decision === "execute") {
    const quality = clamp01((matchScore - 0.82) / 0.18);
    return clamp01(Math.max(0.82, lerp(0.968, 0.994, quality) + 0.003 * margin));
  }

  if (input.decision === "confirm") {
    const base = input.highRisk ? 0.952 : 0.928;
    return clamp01(Math.max(0.82, lerp(base, 0.986, matchScore) + 0.002 * margin));
  }

  if (input.failClosedReason === "AMBIGUOUS_DUPLICATE_NAME") {
    return clamp01(lerp(0.97, 0.995, matchScore));
  }

  if (
    input.failClosedReason === "NO_CANDIDATE" ||
    input.failClosedReason === "UNSUPPORTED_ACTION"
  ) {
    return 0.986;
  }

  if (input.highRisk) {
    // Unmatched high-risk intents are often missed confirmations, so reliability stays low.
    return clamp01(lerp(0.16, 0.3, matchScore));
  }

  // Missing or unexecutable targets: weaker residual matches are more reliably absent.
  return clamp01(lerp(0.978, 0.922, matchScore));
}
