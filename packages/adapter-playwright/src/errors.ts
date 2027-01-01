import { AdapterError, type AdapterErrorCode } from "@talonlabs/adapter-spi";
import type { ActionErrorCode } from "@talonlabs/protocol";

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AdapterError("ABORTED", "Action aborted by voice barge-in.");
  }
}

export async function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  if (!signal) {
    void promise.catch(() => undefined);
    return promise;
  }
  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new AdapterError("ABORTED", "Action aborted by voice barge-in."));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
    // A later teardown rejection must not surface as an unhandled rejection
    // after abort has already settled this race.
    void promise.catch(() => undefined);
  });
}

export function isDetachedError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return (
    message.includes("not attached") ||
    message.includes("detached") ||
    message.includes("stale element") ||
    message.includes("element is stale") ||
    message.includes("no longer attached") ||
    message.includes("element handle is disposed") ||
    message.includes("js handle is disposed") ||
    message.includes("execution context was destroyed") ||
    message.includes("element is not attached to the dom")
  );
}

export function isNotSelectElementError(error: unknown): boolean {
  const lower = errorMessage(error).toLowerCase();
  return (
    lower.includes("not a <select>") ||
    lower.includes("not a select") ||
    lower.includes("is not a select") ||
    (lower.includes("selectoption") && (lower.includes("expected") || lower.includes("select")))
  );
}

export function mapPlaywrightError(error: unknown, fallback: AdapterErrorCode = "UNKNOWN"): AdapterError {
  if (error instanceof AdapterError) {
    return error;
  }
  if (isAbortLike(error)) {
    return new AdapterError("ABORTED", errorMessage(error) || "Action aborted by voice barge-in.");
  }

  const name = errorName(error);
  const message = errorMessage(error);
  const lower = message.toLowerCase();

  if (isDetachedError(error)) {
    return new AdapterError(
      "ELEMENT_NOT_FOUND",
      message || "Target element is stale or detached from the DOM.",
    );
  }
  if (isNotSelectElementError(error)) {
    return new AdapterError(
      "ELEMENT_NOT_INTERACTABLE",
      message || "Target element is not a native select.",
    );
  }
  if (name === "TimeoutError" || lower.includes("timeout") || lower.includes("timed out")) {
    return new AdapterError("TIMEOUT", message || "Playwright operation timed out.", true);
  }
  if (
    lower.includes("not found") ||
    lower.includes("no element") ||
    lower.includes("strict mode violation") ||
    lower.includes("waiting for selector")
  ) {
    return new AdapterError("ELEMENT_NOT_FOUND", message || "Target element was not found.");
  }
  if (
    lower.includes("not visible") ||
    lower.includes("not enabled") ||
    lower.includes("not interactable") ||
    lower.includes("intercepts pointer") ||
    lower.includes("element is not a textbox") ||
    lower.includes("disabled")
  ) {
    return new AdapterError("ELEMENT_NOT_INTERACTABLE", message || "Target element is not interactable.");
  }
  if (lower.includes("navigation") || lower.includes("net::") || lower.includes("unsupported url")) {
    return new AdapterError("NAVIGATION_FAILED", message || "Navigation failed.");
  }
  if (lower.includes("permission") || lower.includes("access denied")) {
    return new AdapterError("PERMISSION_DENIED", message || "Permission denied.");
  }
  if (lower.includes("screenshot")) {
    return new AdapterError("SCREENSHOT_FAILED", message || "Screenshot failed.");
  }
  return new AdapterError(fallback, message || "Unknown Playwright adapter failure.");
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

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function errorName(error: unknown): string {
  if (error instanceof Error) {
    return error.name;
  }
  return "";
}

function isAbortLike(error: unknown): boolean {
  if (error instanceof AdapterError && error.code === "ABORTED") {
    return true;
  }
  const name = errorName(error);
  const message = errorMessage(error).toLowerCase();
  return name === "AbortError" || message.includes("aborted") || message.includes("aborterror");
}
