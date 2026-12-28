export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/core" as const;

export {
  RuntimeError,
  RuntimeCanceledError,
  RuntimeTimeoutError,
  isAbortLike,
} from "./errors.js";
export { PluginRegistry } from "./registry.js";
export { VoiceBrowserRuntime } from "./runtime.js";
export { RuntimeStateMachine, isBusyState } from "./state-machine.js";
export { applyConfidenceGate, rejectEnvelope } from "./confidence-gate.js";
export { applyFinalDecisionPolicy } from "./final-decision-policy.js";
export {
  classifyHighRiskAction,
  intentRequiresConfirmation,
  type HighRiskClassification,
} from "./risk.js";
export { toAdapterAction, isAdapterActionVerb } from "./action-mapping.js";
export { groundTypedValue } from "./typed-value-grounding.js";
export { redactUtterance, buildTelemetryEvent } from "./telemetry.js";
export {
  DEFAULT_RUNTIME_TIMEOUTS,
  RUNTIME_LIFECYCLE_STATES,
  TERMINAL_RUNTIME_STATES,
  type ElementMatcher,
  type FeedbackEvent,
  type FeedbackSink,
  type FinalDecisionPolicy,
  type IntentNormalizer,
  type PendingConfirmation,
  type PluginContext,
  type RuntimeLifecycleState,
  type RuntimeTimeouts,
  type TelemetrySink,
  type TerminalRuntimeState,
  type TurnOutcome,
  type VoiceBrowserRuntimeOptions,
} from "./types.js";
