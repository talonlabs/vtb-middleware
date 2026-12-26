import {
  SCHEMA_VERSION,
  parseActionResult,
  type ActionErrorCode,
  type ActionResult,
} from "@talonlabs/protocol";

export interface LatencyBreakdown {
  captureMs: number;
  matchMs: number;
  executeMs: number;
  feedbackMs: number;
  totalMs: number;
}

export function buildActionResult(input: {
  actionId: string;
  sessionId: string;
  intentId: string;
  success: boolean;
  errorCode: ActionErrorCode;
  errorMessage: string | null;
  aborted: boolean;
  postAction: ActionResult["postAction"];
  latency: LatencyBreakdown;
}): ActionResult {
  return parseActionResult({
    schemaVersion: SCHEMA_VERSION,
    actionId: input.actionId,
    sessionId: input.sessionId,
    intentId: input.intentId,
    success: input.success,
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    aborted: input.aborted,
    postAction: input.postAction,
    latency: input.latency,
  });
}

export function completeLatency(
  startedAt: number,
  parts: Omit<LatencyBreakdown, "totalMs">,
): LatencyBreakdown {
  const totalMs = Math.max(Date.now() - startedAt, parts.captureMs + parts.matchMs + parts.executeMs + parts.feedbackMs);
  return { ...parts, totalMs };
}
