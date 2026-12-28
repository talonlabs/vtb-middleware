import type {
  ActionResult,
  ConfidenceEnvelope,
  DOMSnapshot,
  FailClosedReasonCode,
  IntentIR,
  MatchCandidate,
  TelemetryEvent,
  VoiceInput,
} from "@talonlabs/protocol";
import type { BrowserAdapter } from "@talonlabs/adapter-spi";

export const RUNTIME_LIFECYCLE_STATES = [
  "idle",
  "normalizing",
  "matching",
  "awaiting_confirmation",
  "executing",
  "completed",
  "rejected",
  "canceled",
  "errored",
] as const;

export type RuntimeLifecycleState = (typeof RUNTIME_LIFECYCLE_STATES)[number];

export const TERMINAL_RUNTIME_STATES = [
  "completed",
  "rejected",
  "canceled",
  "errored",
] as const;

export type TerminalRuntimeState = (typeof TERMINAL_RUNTIME_STATES)[number];

export interface PluginContext {
  sessionId: string;
  utteranceId: string;
  signal: AbortSignal;
}

export interface IntentNormalizer {
  normalize(input: VoiceInput, context: PluginContext): Promise<IntentIR>;
}

export interface ElementMatcher {
  match(
    intent: IntentIR,
    snapshot: DOMSnapshot,
    context: PluginContext,
  ): Promise<ConfidenceEnvelope>;
}

export interface FeedbackSink {
  emit(event: FeedbackEvent, context: PluginContext): Promise<void>;
}

export interface TelemetrySink {
  emit(event: TelemetryEvent, context: PluginContext): Promise<void>;
}

export type FeedbackEvent =
  | {
      type: "state";
      state: RuntimeLifecycleState;
      sessionId: string;
      utteranceId: string | null;
    }
  | {
      type: "confirmation_required";
      sessionId: string;
      utteranceId: string;
      intent: IntentIR;
      envelope: ConfidenceEnvelope;
      candidates: MatchCandidate[];
    }
  | {
      type: "rejected";
      sessionId: string;
      utteranceId: string;
      reason: FailClosedReasonCode;
      envelope: ConfidenceEnvelope | null;
      result: ActionResult;
    }
  | {
      type: "completed";
      sessionId: string;
      utteranceId: string;
      result: ActionResult;
    }
  | {
      type: "canceled";
      sessionId: string;
      utteranceId: string;
      result: ActionResult;
    }
  | {
      type: "errored";
      sessionId: string;
      utteranceId: string;
      result: ActionResult;
      message: string;
    };

export interface RuntimeTimeouts {
  normalizeMs: number;
  captureMs: number;
  matchMs: number;
  executeMs: number;
  confirmMs: number;
}

export const DEFAULT_RUNTIME_TIMEOUTS: RuntimeTimeouts = {
  normalizeMs: 8_000,
  captureMs: 8_000,
  matchMs: 8_000,
  executeMs: 15_000,
  confirmMs: 20_000,
};

export type FinalDecisionPolicy = (input: {
  intent: IntentIR;
  snapshot: DOMSnapshot;
  envelope: ConfidenceEnvelope;
}) => ConfidenceEnvelope;

export interface VoiceBrowserRuntimeOptions {
  adapter: BrowserAdapter;
  intentNormalizer: IntentNormalizer;
  elementMatcher: ElementMatcher;
  feedbackSink: FeedbackSink;
  telemetrySink?: TelemetrySink;
  telemetryEnabled?: boolean;
  timeouts?: Partial<RuntimeTimeouts>;
  sessionId?: string;
  /**
   * Optional post-gate policy. It may only preserve or tighten a decision
   * (`execute` -> `confirm` -> `reject`). Invalid output fails closed.
   */
  finalDecisionPolicy?: FinalDecisionPolicy;
  /**
   * When true, skip speech-oriented typed-value grounding so structured
   * callers keep the exact text they supplied. Defaults to false.
   */
  preserveTypedValues?: boolean;
}

export interface TurnOutcome {
  state: RuntimeLifecycleState;
  sessionId: string;
  utteranceId: string | null;
  intent: IntentIR | null;
  snapshot: DOMSnapshot | null;
  envelope: ConfidenceEnvelope | null;
  result: ActionResult | null;
  confirmationRequired: boolean;
}

export interface PendingConfirmation {
  intent: IntentIR;
  snapshot: DOMSnapshot;
  envelope: ConfidenceEnvelope;
  utterance: VoiceInput;
}
