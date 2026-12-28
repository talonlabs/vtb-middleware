import {
  safeParseConfidenceEnvelope,
  type ConfidenceEnvelope,
  type DOMSnapshot,
  type IntentIR,
  type MatchCandidate,
} from "@talonlabs/protocol";
import { rejectEnvelope } from "./confidence-gate.js";
import type { FinalDecisionPolicy } from "./types.js";

const DECISION_RANK: Record<ConfidenceEnvelope["decision"], number> = {
  execute: 0,
  confirm: 1,
  reject: 2,
};

function sameCandidate(left: MatchCandidate | null, right: MatchCandidate | null): boolean {
  if (left === null && right === null) {
    return true;
  }
  if (left === null || right === null) {
    return false;
  }
  return left.elementId === right.elementId && left.fingerprint === right.fingerprint;
}

function blocked(
  intent: IntentIR,
  snapshot: DOMSnapshot,
  envelope: ConfidenceEnvelope,
  note: string,
): ConfidenceEnvelope {
  return rejectEnvelope({
    intentId: intent.intentId,
    snapshotId: snapshot.snapshotId,
    reason: "SAFETY_POLICY_BLOCK",
    envelope,
    note,
  });
}

/**
 * Apply an optional final decision policy and fail closed if it throws,
 * returns a schema-invalid envelope, or tries to loosen the gated decision.
 */
export function applyFinalDecisionPolicy(
  policy: FinalDecisionPolicy | undefined,
  input: {
    intent: IntentIR;
    snapshot: DOMSnapshot;
    envelope: ConfidenceEnvelope;
  },
): ConfidenceEnvelope {
  if (!policy) {
    return input.envelope;
  }

  let proposed: unknown;
  try {
    proposed = policy(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Final decision policy threw.";
    return blocked(input.intent, input.snapshot, input.envelope, message);
  }

  const parsed = safeParseConfidenceEnvelope(proposed);
  if (!parsed.success) {
    return blocked(
      input.intent,
      input.snapshot,
      input.envelope,
      "Final decision policy returned a schema-invalid confidence envelope.",
    );
  }

  const next = parsed.data;
  if (next.intentId !== input.intent.intentId || next.snapshotId !== input.snapshot.snapshotId) {
    return blocked(
      input.intent,
      input.snapshot,
      input.envelope,
      "Final decision policy cannot change the intent ID or snapshot ID.",
    );
  }
  if (!sameCandidate(next.selectedCandidate, input.envelope.selectedCandidate)) {
    return blocked(
      input.intent,
      input.snapshot,
      input.envelope,
      "Final decision policy cannot change the selected candidate.",
    );
  }
  if (DECISION_RANK[next.decision] < DECISION_RANK[input.envelope.decision]) {
    return blocked(
      input.intent,
      input.snapshot,
      input.envelope,
      "Final decision policy cannot loosen a gated decision.",
    );
  }
  return next;
}
