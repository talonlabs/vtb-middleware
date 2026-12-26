import { AdapterError, type AdapterErrorCode } from "@talonlabs/adapter-spi";
import type { ActionErrorCode } from "@talonlabs/protocol";
import { createDeferred } from "./deferred.js";

const STALE_MESSAGE_PATTERNS = [
  "stale element",
  "element is stale",
  "not attached",
  "detached",
  "no longer attached",
  "could not find node",
  "no node with given id",
  "node with given id does not belong",
  "cannot find context with specified id",
  "cannot find object with given id",
  "execution context was destroyed",
  "element handle is disposed",
  "js handle is disposed",
];

const SESSION_CLOSED_PATTERNS = [
  "session with given id not found",
  "no such target",
  "target closed",
  "inspected target navigated or closed",
  "websocket is not open",
  "websocket closed",
  "browser has disconnected",
  "browser closed",
];

export class StaleElementError extends Error {
  constructor(message = "Stale element reference: element is not attached to the document") {
    super(message);
    this.name = "StaleElementError";
  }
}

export class NotInteractableError extends Error {
  constructor(message = "Element is not interactable.") {
    super(message);
    this.name = "NotInteractableError";
  }
}

export class NotSelectElementError extends Error {
  constructor(message = "Element is not a <select> element") {
    super(message);
    this.name = "NotSelectElementError";
  }
}

export class InvalidOptionError extends Error {
  constructor(message = "Unknown option.") {
    super(message);
    this.name = "InvalidOptionError";
  }
}

export class CdpProtocolError extends Error {
  readonly code: number | undefined;
  readonly data: string | undefined;

  constructor(message: string, code?: number, data?: string) {
    super(message);
    this.name = "CdpProtocolError";
    this.code = code;
    this.data = data;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AdapterError("ABORTED", "Action aborted by voice barge-in.");
  }
}

export async function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  if (!signal) {
    return promise;
  }
  const { promise: raced, resolve, reject } = createDeferred<T>();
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
  return raced;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "";
}

function isAbortLike(error: unknown): boolean {
  if (error instanceof AdapterError && error.code === "ABORTED") {
    return true;
  }
  const name = errorName(error);
  const lower = errorMessage(error).toLowerCase();
  return name === "AbortError" || lower.includes("aborted") || lower.includes("aborterror");
}

export function isDetachedCdpError(error: unknown): boolean {
  if (error instanceof StaleElementError) {
    return true;
  }
  const name = errorName(error).toLowerCase();
  if (name === "staleelementerror") {
    return true;
  }
  const lower = errorMessage(error).toLowerCase();
  return STALE_MESSAGE_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function isNotSelectElementError(error: unknown): boolean {
  if (error instanceof NotSelectElementError) {
    return true;
  }
  const lower = errorMessage(error).toLowerCase();
  return (
    lower.includes("not a <select>") ||
    lower.includes("not a select") ||
    lower.includes("is not a select") ||
    (lower.includes("selectoption") && (lower.includes("expected") || lower.includes("select")))
  );
}

export function isInvalidOptionError(error: unknown): boolean {
  if (error instanceof InvalidOptionError) {
    return true;
  }
  const lower = errorMessage(error).toLowerCase();
  return (
    lower.includes("unknown option") ||
    lower.includes("multiple options match") ||
    lower.includes("option not found")
  );
}

export function isStaleCdpError(error: unknown): boolean {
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

export function mapCdpError(
  error: unknown,
  fallback: AdapterErrorCode = "UNKNOWN",
): AdapterError {
  if (error instanceof AdapterError) {
    return error;
  }
  if (isAbortLike(error)) {
    return new AdapterError("ABORTED", errorMessage(error) || "Action aborted by voice barge-in.");
  }
  const name = errorName(error);
  const message = errorMessage(error);
  const lower = message.toLowerCase();

  if (isDetachedCdpError(error)) {
    return new AdapterError(
      "ELEMENT_NOT_FOUND",
      message || "Target element is stale or detached from the DOM.",
      true,
    );
  }
  if (SESSION_CLOSED_PATTERNS.some((pattern) => lower.includes(pattern))) {
    return new AdapterError(
      "NOT_CONNECTED",
      message || "CDP session or target is no longer available.",
    );
  }
  if (
    error instanceof NotInteractableError ||
    lower.includes("not interactable") ||
    lower.includes("not visible") ||
    lower.includes("not enabled") ||
    lower.includes("not editable") ||
    lower.includes("not a textbox") ||
    lower.includes("intercepts pointer") ||
    lower.includes("obscured") ||
    lower.includes("disabled") ||
    lower.includes("read-only") ||
    lower.includes("readonly")
  ) {
    return new AdapterError(
      "ELEMENT_NOT_INTERACTABLE",
      message || "Target element is not interactable.",
    );
  }
  if (isNotSelectElementError(error)) {
    return new AdapterError(
      "ELEMENT_NOT_INTERACTABLE",
      message || "Target element is not a native select.",
    );
  }
  if (isInvalidOptionError(error)) {
    return new AdapterError("INVALID_ACTION", message || "Unknown option.");
  }
  if (name === "TimeoutError" || lower.includes("timeout") || lower.includes("timed out")) {
    return new AdapterError("TIMEOUT", message || "CDP operation timed out.", true);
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
    lower.includes("navigation") ||
    lower.includes("net::") ||
    lower.includes("err_") ||
    lower.includes("unsupported url")
  ) {
    return new AdapterError("NAVIGATION_FAILED", message || "Navigation failed.");
  }
  if (lower.includes("permission") || lower.includes("access denied")) {
    return new AdapterError("PERMISSION_DENIED", message || "Permission denied.");
  }
  if (lower.includes("screenshot")) {
    return new AdapterError("SCREENSHOT_FAILED", message || "Screenshot failed.");
  }
  return new AdapterError(fallback, message || "Unknown CDP adapter failure.");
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
