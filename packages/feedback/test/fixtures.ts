import {
  SCHEMA_VERSION,
  type ActionResult,
  type ConfidenceEnvelope,
  type MatchCandidate,
} from "@talonlabs/protocol";

export const ZH_DONE_PREFIX = "\u5df2\u5b8c\u6210";
export const ZH_CONFIRM_HINT = "\u786e\u8ba4";
export const ZH_RETRY_HINT = "\u518d\u8bd5";

function candidate(
  rank: number,
  elementId: string,
  matchedText: string,
  score: number,
): MatchCandidate {
  return {
    schemaVersion: SCHEMA_VERSION,
    elementId,
    fingerprint: `fp_${elementId}`,
    score,
    rank,
    reasons: [`rank ${rank} match`],
    crossLingual: {
      queryLocale: "en",
      elementLocale: "en",
      strategy: "exact",
      queryText: matchedText,
      matchedText,
    },
  };
}

export function executeEnvelope(): ConfidenceEnvelope {
  const selected = candidate(1, "el_submit", "Submit", 0.96);
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_1",
    snapshotId: "snap_1",
    calibratedScore: 0.96,
    decision: "execute",
    failClosedReason: null,
    selectedCandidate: selected,
    candidates: [selected],
    thresholds: { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: ["score above execute threshold"],
  };
}

export function confirmEnvelope(): ConfidenceEnvelope {
  const first = candidate(1, "el_submit", "Submit", 0.78);
  const second = candidate(2, "el_submit_order", "Submit Order", 0.74);
  const third = candidate(3, "el_save", "Save", 0.71);
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_confirm",
    snapshotId: "snap_1",
    calibratedScore: 0.78,
    decision: "confirm",
    failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
    selectedCandidate: first,
    candidates: [first, second, third],
    thresholds: { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: ["medium confidence requires spoken confirmation"],
  };
}

export function rejectEnvelope(
  reason: ConfidenceEnvelope["failClosedReason"] = "LOW_CONFIDENCE",
): ConfidenceEnvelope {
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_reject",
    snapshotId: "snap_1",
    calibratedScore: 0.2,
    decision: "reject",
    failClosedReason: reason,
    selectedCandidate: null,
    candidates: [],
    thresholds: { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: ["fail closed"],
  };
}

export function duplicateNameEnvelope(): ConfidenceEnvelope {
  const first = candidate(1, "el_ok_left", "OK", 0.81);
  const second = candidate(2, "el_ok_right", "OK", 0.8);
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_dup",
    snapshotId: "snap_1",
    calibratedScore: 0.81,
    decision: "reject",
    failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
    selectedCandidate: null,
    candidates: [first, second],
    thresholds: { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: ["duplicate accessible name"],
  };
}

export function actionResult(
  overrides: Partial<ActionResult> & Pick<ActionResult, "success" | "errorCode">,
): ActionResult {
  return {
    schemaVersion: SCHEMA_VERSION,
    actionId: "act_1",
    sessionId: "sess_1",
    intentId: "intent_1",
    errorMessage: overrides.success ? null : "action failed",
    aborted: overrides.errorCode === "ABORTED",
    postAction: {
      url: "https://example.test/done",
      title: "Done",
      snapshotId: "snap_2",
      interactiveElementCount: 3,
    },
    latency: {
      captureMs: 12,
      matchMs: 8,
      executeMs: 20,
      feedbackMs: 4,
      totalMs: 44,
    },
    ...overrides,
  };
}
