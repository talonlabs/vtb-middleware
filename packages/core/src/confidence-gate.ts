import {
  SCHEMA_VERSION,
  safeParseConfidenceEnvelope,
  type ConfidenceEnvelope,
  type FailClosedReasonCode,
  type DOMSnapshot,
  type IntentIR,
} from "@talonlabs/protocol";
import { intentRequiresConfirmation } from "./risk.js";

export function rejectEnvelope(input: {
  intentId: string;
  snapshotId: string;
  reason: FailClosedReasonCode;
  envelope?: ConfidenceEnvelope | null;
  note: string;
}): ConfidenceEnvelope {
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: input.intentId,
    snapshotId: input.snapshotId,
    calibratedScore: input.envelope?.calibratedScore ?? 0,
    decision: "reject",
    failClosedReason: input.reason,
    selectedCandidate: null,
    candidates: input.envelope?.candidates ?? [],
    thresholds: input.envelope?.thresholds ?? { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: [...(input.envelope?.policyNotes ?? []), input.note],
  };
}

export function applyConfidenceGate(
  intent: IntentIR,
  envelope: unknown,
  snapshotId: string,
  snapshot?: DOMSnapshot | null,
): ConfidenceEnvelope {
  const parsed = safeParseConfidenceEnvelope(envelope);
  if (!parsed.success) {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId,
      reason: "SAFETY_POLICY_BLOCK",
      note: "Matcher returned a schema-invalid confidence envelope.",
    });
  }

  let gated = parsed.data;

  if (gated.intentId !== intent.intentId || gated.snapshotId !== snapshotId) {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId,
      reason: "STALE_SNAPSHOT",
      envelope: gated,
      note: "Confidence envelope does not match the current intent or snapshot.",
    });
  }

  if (gated.calibratedScore < gated.thresholds.confirmMin && gated.decision !== "reject") {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId,
      reason: "LOW_CONFIDENCE",
      envelope: gated,
      note: "Calibrated score is below the confirm threshold.",
    });
  }

  if (gated.failClosedReason === "AMBIGUOUS_DUPLICATE_NAME" && gated.decision === "execute") {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId,
      reason: "AMBIGUOUS_DUPLICATE_NAME",
      envelope: gated,
      note: "Duplicate accessible names cannot execute.",
    });
  }

  const selectedId = gated.selectedCandidate?.elementId;
  const matched =
    selectedId && snapshot
      ? snapshot.elements.find((element) => element.elementId === selectedId) ?? null
      : null;
  const matchedRole = matched?.role ?? null;
  const matchedAccessibleName = matched?.accessibleName ?? null;
  const foregroundDialog = matched?.attributes["data-vtb-layer"] === "foreground";
  const requiresConfirmation =
    intentRequiresConfirmation(intent, matchedRole, matchedAccessibleName) && !foregroundDialog;

  if (
    !requiresConfirmation &&
    gated.decision === "confirm" &&
    gated.failClosedReason === "HIGH_RISK_CONFIRMATION_REQUIRED" &&
    gated.selectedCandidate &&
    gated.calibratedScore >= gated.thresholds.executeMin
  ) {
    gated = {
      ...gated,
      decision: "execute",
      failClosedReason: null,
      policyNotes: [
        ...gated.policyNotes,
        foregroundDialog
          ? "Foreground dialog controls are treated as the confirmation surface."
          : "Tab navigation is treated as a non-destructive click.",
      ],
    };
  }

  if (requiresConfirmation && gated.decision === "execute") {
    gated = {
      ...gated,
      decision: "confirm",
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
      policyNotes: [...gated.policyNotes, "High-risk intents require explicit confirmation."],
    };
  }

  if (gated.decision === "execute" && gated.selectedCandidate === null) {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId,
      reason: "NO_CANDIDATE",
      envelope: gated,
      note: "Execute decisions require a selected candidate.",
    });
  }

  return gated;
}
