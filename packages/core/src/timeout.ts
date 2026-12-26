import { RuntimeCanceledError, RuntimeTimeoutError } from "./errors.js";

export function throwIfAborted(signal: AbortSignal, message?: string): void {
  if (signal.aborted) {
    throw new RuntimeCanceledError(message);
  }
}

export async function runWithTimeout<T>(
  step: string,
  timeoutMs: number,
  parentSignal: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  throwIfAborted(parentSignal);

  const timeoutController = new AbortController();
  const combined = AbortSignal.any([parentSignal, timeoutController.signal]);
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);

  const abortPromise = new Promise<never>((_, reject) => {
    const onAbort = () => {
      if (parentSignal.aborted) {
        reject(new RuntimeCanceledError());
        return;
      }
      if (timedOut || timeoutController.signal.aborted) {
        reject(new RuntimeTimeoutError(step, timeoutMs));
      }
    };
    if (combined.aborted) {
      onAbort();
      return;
    }
    combined.addEventListener("abort", onAbort, { once: true });
  });

  const workPromise = work(combined);
  void workPromise.catch(() => undefined);

  try {
    return await Promise.race([workPromise, abortPromise]);
  } catch (error) {
    if (parentSignal.aborted) {
      throw new RuntimeCanceledError();
    }
    if (timedOut) {
      throw new RuntimeTimeoutError(step, timeoutMs);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
