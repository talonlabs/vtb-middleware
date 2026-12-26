export const SDK_ERROR_CODES = [
  "CLOSED",
  "NOT_CONNECTED",
  "INVALID_ADAPTER",
  "ADAPTER_LOAD_FAILED",
  "CONFIRMATION_NOT_PENDING",
  "INVALID_UTTERANCE",
  "ABORTED",
] as const;

export type SdkErrorCode = (typeof SDK_ERROR_CODES)[number];

export class SdkError extends Error {
  readonly code: SdkErrorCode;

  constructor(code: SdkErrorCode, message: string) {
    super(message);
    this.name = "SdkError";
    this.code = code;
  }
}

export function isSdkError(error: unknown): error is SdkError {
  return error instanceof SdkError;
}
