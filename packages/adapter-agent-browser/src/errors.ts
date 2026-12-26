import { AdapterError, type AdapterErrorCode } from "@talonlabs/adapter-spi";
import type { ActionErrorCode } from "@talonlabs/protocol";
import type { AgentBrowserCommandResult } from "./client.js";

const STALE_RESULT_CODES: Record<string, true> = {
  unknown_ref: true,
  stale_ref: true,
  detached: true,
  not_attached: true,
  not_found: true,
  invalid_ref: true,
};

const STALE_MESSAGE_PATTERNS = [
  "unknown ref",
  "not attached",
  "detached",
  "stale element",
  "element is stale",
  "no longer loaded",
  "execution context was destroyed",
  "not found",
];

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AdapterError("ABORTED", "Action aborted by voice barge-in.");
  }
}

function isStaleFailure(result: AgentBrowserCommandResult): boolean {
  const code = (result.code ?? "").trim().toLowerCase();
  if (code === "option_not_found") {
    return false;
  }
  if (STALE_RESULT_CODES[code] === true) {
    return true;
  }
  const lower = (result.error ?? "").toLowerCase();
  return STALE_MESSAGE_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function isStaleAgentBrowserError(error: unknown): boolean {
  if (!(error instanceof AdapterError)) {
    return false;
  }
  if (error.code !== "ELEMENT_NOT_FOUND") {
    return false;
  }
  if (error.retryable) {
    return true;
  }
  const lower = error.message.toLowerCase();
  return STALE_MESSAGE_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function isAriaSelectFallbackFailure(
  result: AgentBrowserCommandResult,
  role: string,
): boolean {
  if (role !== "combobox" && role !== "listbox") {
    return false;
  }
  const code = (result.code ?? "").trim().toLowerCase();
  const lower = (result.error ?? "").toLowerCase();
  if (
    code === "not_a_select" ||
    code === "not_select" ||
    code === "unsupported" ||
    code === "not_supported" ||
    code === "option_not_found" ||
    code === "invalid"
  ) {
    return true;
  }
  return (
    lower.includes("not a select") ||
    lower.includes("not a <select>") ||
    lower.includes("cannot select") ||
    lower.includes("unsupported select")
  );
}

export function mapAgentBrowserFailure(
  result: AgentBrowserCommandResult,
  fallback: AdapterErrorCode = "UNKNOWN",
): AdapterError {
  const code = (result.code ?? "").toLowerCase();
  const message = result.error ?? "agent-browser command failed";
  const lower = message.toLowerCase();

  if (code === "aborted" || lower.includes("aborted") || lower.includes("aborterror")) {
    return new AdapterError("ABORTED", message);
  }
  if (
    code === "not_found" ||
    code === "unknown_ref" ||
    code === "stale_ref" ||
    code === "detached" ||
    code === "not_attached" ||
    isStaleFailure(result)
  ) {
    return new AdapterError("ELEMENT_NOT_FOUND", message, isStaleFailure(result));
  }
  if (
    code === "not_interactable" ||
    code === "not_editable" ||
    code === "disabled" ||
    code === "read_only" ||
    lower.includes("not interactable") ||
    lower.includes("not visible") ||
    lower.includes("disabled")
  ) {
    return new AdapterError("ELEMENT_NOT_INTERACTABLE", message);
  }
  if (code === "not_a_select" || code === "not_select") {
    return new AdapterError("ELEMENT_NOT_INTERACTABLE", message);
  }
  if (code === "timeout" || lower.includes("timeout") || lower.includes("timed out")) {
    return new AdapterError("TIMEOUT", message, true);
  }
  if (code === "navigation_failed" || lower.includes("navigation")) {
    return new AdapterError("NAVIGATION_FAILED", message);
  }
  if (code === "option_not_found" || code === "ambiguous" || code === "invalid") {
    return new AdapterError("INVALID_ACTION", message);
  }
  if (code === "permission_denied" || lower.includes("permission")) {
    return new AdapterError("PERMISSION_DENIED", message);
  }
  if (fallback === "SCREENSHOT_FAILED" || lower.includes("screenshot")) {
    return new AdapterError("SCREENSHOT_FAILED", message);
  }
  if (fallback === "SNAPSHOT_FAILED") {
    return new AdapterError("SNAPSHOT_FAILED", message);
  }
  return new AdapterError(fallback, message);
}

export function mapThrownError(error: unknown, fallback: AdapterErrorCode = "UNKNOWN"): AdapterError {
  if (error instanceof AdapterError) {
    return error;
  }
  if (error instanceof Error && (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"))) {
    return new AdapterError("ABORTED", error.message || "Action aborted by voice barge-in.");
  }
  const message = error instanceof Error ? error.message : String(error);
  return mapAgentBrowserFailure({ success: false, error: message }, fallback);
}

export function mapAdapterErrorToAction(code: AdapterErrorCode): ActionErrorCode {
  switch (code) {
    case "ELEMENT_NOT_FOUND":
      return "ELEMENT_NOT_FOUND";
    case "ELEMENT_NOT_INTERACTABLE":
      return "ELEMENT_NOT_INTERACTABLE";
    case "TIMEOUT":
      return "TIMEOUT";
    case "ABORTED":
      return "ABORTED";
    case "NAVIGATION_FAILED":
      return "NAVIGATION_FAILED";
    case "ACTION_UNSUPPORTED":
      return "UNSUPPORTED_ACTION";
    case "INVALID_ACTION":
      return "VALIDATION_FAILED";
    default:
      return "ADAPTER_ERROR";
  }
}
