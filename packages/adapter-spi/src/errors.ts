export const ADAPTER_ERROR_CODES = [
  "NOT_CONNECTED",
  "ALREADY_CONNECTED",
  "TIMEOUT",
  "ELEMENT_NOT_FOUND",
  "ELEMENT_NOT_INTERACTABLE",
  "ACTION_UNSUPPORTED",
  "NAVIGATION_FAILED",
  "SNAPSHOT_FAILED",
  "SCREENSHOT_FAILED",
  "ABORTED",
  "PERMISSION_DENIED",
  "INVALID_ACTION",
  "UNKNOWN",
] as const;

export type AdapterErrorCode = (typeof ADAPTER_ERROR_CODES)[number];

export class AdapterError extends Error {
  readonly code: AdapterErrorCode;
  readonly retryable: boolean;

  constructor(code: AdapterErrorCode, message: string, retryable = false) {
    super(message);
    this.name = "AdapterError";
    this.code = code;
    this.retryable = retryable;
  }
}

export function isAdapterError(value: unknown): value is AdapterError {
  return value instanceof AdapterError;
}
