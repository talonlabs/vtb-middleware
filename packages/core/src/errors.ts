export class RuntimeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "RuntimeError";
    this.code = code;
  }
}

export class RuntimeCanceledError extends RuntimeError {
  constructor(message = "Turn canceled by voice barge-in.") {
    super("ABORTED", message);
    this.name = "RuntimeCanceledError";
  }
}

export class RuntimeTimeoutError extends RuntimeError {
  readonly step: string;

  constructor(step: string, timeoutMs: number) {
    super("TIMEOUT", `${step} timed out after ${timeoutMs}ms.`);
    this.name = "RuntimeTimeoutError";
    this.step = step;
  }
}

export function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { name?: string; code?: string };
  return (
    candidate.name === "AbortError" ||
    candidate.name === "RuntimeCanceledError" ||
    candidate.code === "ABORTED"
  );
}
