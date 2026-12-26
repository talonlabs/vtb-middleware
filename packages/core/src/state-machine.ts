import type { RuntimeLifecycleState } from "./types.js";
import { RuntimeError } from "./errors.js";

const ALLOWED_TRANSITIONS: Record<RuntimeLifecycleState, readonly RuntimeLifecycleState[]> = {
  idle: ["normalizing", "canceled"],
  normalizing: ["matching", "canceled", "errored", "rejected"],
  matching: ["executing", "awaiting_confirmation", "rejected", "canceled", "errored"],
  awaiting_confirmation: ["executing", "canceled"],
  executing: ["completed", "canceled", "errored"],
  completed: ["normalizing"],
  rejected: ["normalizing"],
  canceled: ["normalizing"],
  errored: ["normalizing"],
};

export class RuntimeStateMachine {
  private state: RuntimeLifecycleState = "idle";

  getState(): RuntimeLifecycleState {
    return this.state;
  }

  canTransition(next: RuntimeLifecycleState): boolean {
    return ALLOWED_TRANSITIONS[this.state].includes(next);
  }

  transition(next: RuntimeLifecycleState): RuntimeLifecycleState {
    if (this.state === next) {
      return this.state;
    }
    if (!this.canTransition(next)) {
      throw new RuntimeError(
        "INVALID_TRANSITION",
        `Cannot transition from ${this.state} to ${next}.`,
      );
    }
    this.state = next;
    return this.state;
  }

  resetToIdle(): void {
    this.state = "idle";
  }
}

export function isBusyState(state: RuntimeLifecycleState): boolean {
  return (
    state === "normalizing" ||
    state === "matching" ||
    state === "awaiting_confirmation" ||
    state === "executing"
  );
}
