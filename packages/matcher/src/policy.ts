import {
  SCHEMA_VERSION,
  parseConfidenceEnvelope,
  type ConfidenceEnvelope,
  type FailClosedReasonCode,
  type IntentIR,
  type MatchCandidate,
  type MatchDecision,
} from "@talonlabs/protocol";

export interface MatchThresholds {
  executeMin: number;
  confirmMin: number;
}

export const DEFAULT_THRESHOLDS: MatchThresholds = {
  executeMin: 0.82,
  confirmMin: 0.55,
};

export interface PolicyInput {
  intent: IntentIR;
  snapshotId: string;
  candidates: MatchCandidate[];
  calibratedScore: number;
  thresholds: MatchThresholds;
  duplicateMargin: number;
  duplicateAmbiguous: boolean;
  marginAmbiguous?: boolean;
}

function isHighRisk(intent: IntentIR): boolean {
  return (
    intent.safety.requiresConfirmation ||
    intent.safety.riskLevel === "high" ||
    intent.safety.riskLevel === "critical"
  );
}

export function decideEnvelope(input: PolicyInput): ConfidenceEnvelope {
  const { intent, snapshotId, candidates, calibratedScore, thresholds } = input;
  const top = candidates[0] ?? null;
  const notes: string[] = [];

  let decision: MatchDecision = "reject";
  let failClosedReason: FailClosedReasonCode | null = "NO_CANDIDATE";
  let selected: MatchCandidate | null = null;

  if (!top) {
    notes.push("no interactive candidate remained after scoring");
  } else if (calibratedScore < thresholds.confirmMin) {
    decision = "reject";
    failClosedReason = "LOW_CONFIDENCE";
    selected = null;
    notes.push("calibrated score is below the confirm threshold");
  } else if (isHighRisk(intent) && top) {
    decision = "confirm";
    failClosedReason = "HIGH_RISK_CONFIRMATION_REQUIRED";
    selected = top;
    notes.push(
      input.duplicateAmbiguous
        ? "high-risk duplicate names require confirmation before a deterministic row is used"
        : "high-risk intent requires explicit confirmation",
    );
  } else if (input.duplicateAmbiguous) {
    decision = "reject";
    failClosedReason = "AMBIGUOUS_DUPLICATE_NAME";
    selected = null;
    notes.push("duplicate accessible name without a sufficient disambiguating margin");
  } else if (input.marginAmbiguous) {
    decision = "confirm";
    failClosedReason = "SAFETY_POLICY_BLOCK";
    selected = top;
    notes.push("top candidates are too close to execute without confirmation");
  } else if (calibratedScore >= thresholds.executeMin) {
    decision = "execute";
    failClosedReason = null;
    selected = top;
    notes.push("unique candidate scored at or above the execute threshold");
  } else {
    decision = "confirm";
    failClosedReason = "SAFETY_POLICY_BLOCK";
    selected = top;
    notes.push("score is between confirm and execute thresholds");
  }

  return parseConfidenceEnvelope({
    schemaVersion: SCHEMA_VERSION,
    intentId: intent.intentId,
    snapshotId,
    calibratedScore,
    decision,
    failClosedReason,
    selectedCandidate: selected,
    candidates,
    thresholds,
    policyNotes: notes,
  });
}
