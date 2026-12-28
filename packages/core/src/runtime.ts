import {
  parseIntentIR,
  parseVoiceInput,
  ProtocolValidationError,
  type ActionErrorCode,
  type ActionResult,
  type ConfidenceEnvelope,
  type DOMSnapshot,
  type FailClosedReasonCode,
  type IntentIR,
  type TelemetrySignal,
  type VoiceInput,
} from "@talonlabs/protocol";
import {
  hasAction,
  isAdapterError,
  type AdapterActionResult,
  type BrowserAdapter,
} from "@talonlabs/adapter-spi";
import { isAdapterActionVerb, toAdapterAction } from "./action-mapping.js";
import { applyConfidenceGate, rejectEnvelope } from "./confidence-gate.js";
import { applyFinalDecisionPolicy } from "./final-decision-policy.js";
import { groundTypedValue } from "./typed-value-grounding.js";
import {
  RuntimeCanceledError,
  RuntimeError,
  RuntimeTimeoutError,
  isAbortLike,
} from "./errors.js";
import { PluginRegistry } from "./registry.js";
import { buildActionResult, completeLatency } from "./result.js";
import { RuntimeStateMachine, isBusyState } from "./state-machine.js";
import { buildTelemetryEvent } from "./telemetry.js";
import { runWithTimeout, throwIfAborted } from "./timeout.js";
import {
  DEFAULT_RUNTIME_TIMEOUTS,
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
  type TurnOutcome,
  type VoiceBrowserRuntimeOptions,
} from "./types.js";

interface TurnContext {
  utterance: VoiceInput;
  controller: AbortController;
  startedAt: number;
  actionId: string;
  intent: IntentIR | null;
  snapshot: DOMSnapshot | null;
  envelope: ConfidenceEnvelope | null;
  captureMs: number;
  matchMs: number;
  executeMs: number;
  feedbackMs: number;
}

export class VoiceBrowserRuntime {
  private readonly adapter: BrowserAdapter;
  private readonly intentNormalizer: IntentNormalizer;
  private readonly elementMatcher: ElementMatcher;
  private readonly feedbackSink: FeedbackSink;
  private readonly telemetrySink: TelemetrySink | undefined;
  private readonly telemetryEnabled: boolean;
  private readonly timeouts: RuntimeTimeouts;
  private readonly finalDecisionPolicy: FinalDecisionPolicy | undefined;
  private readonly preserveTypedValues: boolean;
  private readonly machine = new RuntimeStateMachine();
  private sessionId: string;
  private turn: TurnContext | null = null;
  private pending: PendingConfirmation | null = null;
  private confirmTimer: ReturnType<typeof setTimeout> | null = null;
  private lastOutcome: TurnOutcome | null = null;
  private actionSeq = 0;
  private eventSeq = 0;
  private cancelWaiters: Array<(outcome: TurnOutcome) => void> = [];

  constructor(options: VoiceBrowserRuntimeOptions) {
    this.adapter = options.adapter;
    this.intentNormalizer = options.intentNormalizer;
    this.elementMatcher = options.elementMatcher;
    this.feedbackSink = options.feedbackSink;
    this.telemetrySink = options.telemetrySink;
    this.telemetryEnabled = options.telemetryEnabled === true;
    this.timeouts = { ...DEFAULT_RUNTIME_TIMEOUTS, ...options.timeouts };
    this.finalDecisionPolicy = options.finalDecisionPolicy;
    this.preserveTypedValues = options.preserveTypedValues === true;
    this.sessionId = options.sessionId ?? "sess_unbound";
  }

  static fromRegistry(
    registry: PluginRegistry,
    options: Omit<
      VoiceBrowserRuntimeOptions,
      "intentNormalizer" | "elementMatcher" | "feedbackSink" | "telemetrySink"
    > & { telemetrySink?: TelemetrySink },
  ): VoiceBrowserRuntime {
    return new VoiceBrowserRuntime({
      ...options,
      intentNormalizer: registry.requireIntentNormalizer(),
      elementMatcher: registry.requireElementMatcher(),
      feedbackSink: registry.requireFeedbackSink(),
      telemetrySink: options.telemetrySink ?? registry.getTelemetrySink(),
    });
  }

  getState(): RuntimeLifecycleState {
    return this.machine.getState();
  }

  getPendingConfirmation(): PendingConfirmation | null {
    return this.pending;
  }

  async connect(): Promise<void> {
    await this.adapter.connect({ sessionId: this.sessionId });
  }

  async disconnect(): Promise<void> {
    await this.cancel("explicit_cancel");
    await this.adapter.disconnect();
  }

  async handleVoiceInput(input: VoiceInput): Promise<TurnOutcome> {
    let utterance: VoiceInput;
    try {
      utterance = parseVoiceInput(input);
    } catch (error) {
      return this.failValidation(input, error);
    }

    this.sessionId = utterance.sessionId;

    if (utterance.bargeIn.active) {
      await this.cancel(utterance.bargeIn.reason ?? "user_speech");
      return this.canceledOutcome(utterance);
    }

    if (utterance.kind !== "final") {
      return this.snapshotOutcome(utterance.utteranceId);
    }

    if (isBusyState(this.machine.getState())) {
      await this.cancel("user_speech");
    }

    const turn = this.beginTurn(utterance);
    try {
      await this.transition("normalizing", turn);
      const intent = await runWithTimeout(
        "normalize",
        this.timeouts.normalizeMs,
        turn.controller.signal,
        (signal) => this.intentNormalizer.normalize(utterance, this.context(turn, signal)),
      );
      turn.intent = parseIntentIR(intent);
      throwIfAborted(turn.controller.signal);

      if (turn.intent.action === "cancel") {
        return await this.finishCanceled(turn, "Intent requested cancellation.");
      }

      await this.transition("matching", turn);
      const captureStarted = Date.now();
      turn.snapshot = await runWithTimeout(
        "capture",
        this.timeouts.captureMs,
        turn.controller.signal,
        () =>
          this.adapter.captureSnapshot({
            sessionId: utterance.sessionId,
          }),
      );
      turn.captureMs = Date.now() - captureStarted;
      throwIfAborted(turn.controller.signal);

      const matchStarted = Date.now();
      const rawEnvelope = await runWithTimeout(
        "match",
        this.timeouts.matchMs,
        turn.controller.signal,
        (signal) =>
          this.elementMatcher.match(turn.intent as IntentIR, turn.snapshot as DOMSnapshot, this.context(turn, signal)),
      );
      turn.matchMs = Date.now() - matchStarted;
      throwIfAborted(turn.controller.signal);

      turn.envelope = applyConfidenceGate(
        turn.intent,
        rawEnvelope,
        turn.snapshot.snapshotId,
        turn.snapshot,
      );

      if (!this.isAdapterActionSupported(turn.intent)) {
        turn.envelope = rejectEnvelope({
          intentId: turn.intent.intentId,
          snapshotId: turn.snapshot.snapshotId,
          reason: "UNSUPPORTED_ACTION",
          envelope: turn.envelope,
          note: `Action ${turn.intent.action} is not supported by the adapter.`,
        });
      }

      turn.envelope = applyFinalDecisionPolicy(this.finalDecisionPolicy, {
        intent: turn.intent,
        snapshot: turn.snapshot,
        envelope: turn.envelope,
      });

      if (turn.envelope.decision === "reject") {
        return await this.finishRejected(turn, turn.envelope.failClosedReason ?? "SAFETY_POLICY_BLOCK");
      }

      if (!this.preserveTypedValues) {
        turn.intent = groundTypedValue(turn.intent, turn.envelope.selectedCandidate, turn.snapshot);
      }

      if (turn.envelope.decision === "confirm") {
        return await this.pauseForConfirmation(turn);
      }

      return await this.executeTurn(turn);
    } catch (error) {
      return await this.finishFromError(turn, error);
    }
  }

  async confirm(): Promise<TurnOutcome> {
    if (this.machine.getState() !== "awaiting_confirmation" || !this.turn || !this.pending) {
      throw new RuntimeError("INVALID_STATE", "No confirmation is pending.");
    }
    this.clearConfirmTimer();
    const turn = this.turn;
    this.pending = null;
    try {
      return await this.executeTurn(turn);
    } catch (error) {
      return await this.finishFromError(turn, error);
    }
  }

  async decline(): Promise<TurnOutcome> {
    if (this.machine.getState() !== "awaiting_confirmation" || !this.turn) {
      throw new RuntimeError("INVALID_STATE", "No confirmation is pending.");
    }
    this.clearConfirmTimer();
    this.pending = null;
    return this.finishCanceled(this.turn, "User declined confirmation.");
  }

  async cancel(reason: "user_speech" | "explicit_cancel" | "timeout" = "explicit_cancel"): Promise<void> {
    const state = this.machine.getState();
    if (!isBusyState(state) || !this.turn) {
      return;
    }

    this.clearConfirmTimer();
    this.pending = null;
    this.turn.controller.abort();

    if (state === "awaiting_confirmation") {
      await this.finishCanceled(this.turn, `Confirmation canceled (${reason}).`);
      return;
    }

    await new Promise<void>((resolve) => {
      const check = () => {
        if (!isBusyState(this.machine.getState())) {
          resolve();
          return;
        }
        this.cancelWaiters.push(() => resolve());
      };
      check();
    });
  }

  private beginTurn(utterance: VoiceInput): TurnContext {
    this.actionSeq += 1;
    const turn: TurnContext = {
      utterance,
      controller: new AbortController(),
      startedAt: Date.now(),
      actionId: `act_${utterance.utteranceId}_${this.actionSeq}`,
      intent: null,
      snapshot: null,
      envelope: null,
      captureMs: 0,
      matchMs: 0,
      executeMs: 0,
      feedbackMs: 0,
    };
    this.turn = turn;
    this.pending = null;
    return turn;
  }

  private context(turn: TurnContext, signal: AbortSignal = turn.controller.signal): PluginContext {
    return {
      sessionId: turn.utterance.sessionId,
      utteranceId: turn.utterance.utteranceId,
      signal,
    };
  }

  private async transition(next: RuntimeLifecycleState, turn: TurnContext): Promise<void> {
    this.machine.transition(next);
    await this.emitFeedback(
      {
        type: "state",
        state: next,
        sessionId: turn.utterance.sessionId,
        utteranceId: turn.utterance.utteranceId,
      },
      turn,
    );
  }

  private async pauseForConfirmation(turn: TurnContext): Promise<TurnOutcome> {
    const envelope = turn.envelope as ConfidenceEnvelope;
    const intent = turn.intent as IntentIR;
    this.pending = {
      intent,
      snapshot: turn.snapshot as DOMSnapshot,
      envelope,
      utterance: turn.utterance,
    };
    await this.transition("awaiting_confirmation", turn);
    await this.emitFeedback(
      {
        type: "confirmation_required",
        sessionId: turn.utterance.sessionId,
        utteranceId: turn.utterance.utteranceId,
        intent,
        envelope,
        candidates: envelope.candidates,
      },
      turn,
    );
    await this.emitTelemetry(turn, "confirm");
    this.confirmTimer = setTimeout(() => {
      void this.cancel("timeout");
    }, this.timeouts.confirmMs);

    const outcome = this.makeOutcome(turn, {
      confirmationRequired: true,
      result: null,
    });
    this.lastOutcome = outcome;
    return outcome;
  }

  private async executeTurn(turn: TurnContext): Promise<TurnOutcome> {
    const intent = turn.intent as IntentIR;
    const envelope = turn.envelope as ConfidenceEnvelope;
    await this.transition("executing", turn);
    throwIfAborted(turn.controller.signal);

    if (this.shouldSkipToggle(intent, turn.snapshot, envelope.selectedCandidate?.elementId ?? null)) {
      const skipped = this.assembleResult(turn, {
        success: true,
        errorCode: "NONE",
        errorMessage: null,
        aborted: false,
      });
      await this.transition("completed", turn);
      await this.emitFeedback(
        {
          type: "completed",
          sessionId: turn.utterance.sessionId,
          utteranceId: turn.utterance.utteranceId,
          result: skipped,
        },
        turn,
      );
      await this.emitTelemetry(turn, "execute");
      return this.settle(turn, skipped, false);
    }

    const action = toAdapterAction(intent, envelope.selectedCandidate, this.adapter.getCapabilities());
    const executeStarted = Date.now();
    const adapterResult = await runWithTimeout(
      "execute",
      this.timeouts.executeMs,
      turn.controller.signal,
      (signal) =>
        this.adapter.executeAction(action, {
          sessionId: turn.utterance.sessionId,
          intentId: intent.intentId,
          actionId: turn.actionId,
          signal,
        }),
    );
    turn.executeMs = Date.now() - executeStarted;

    if (!adapterResult.success) {
      return this.finishAdapterFailure(turn, adapterResult);
    }

    const result = this.assembleResult(turn, {
      success: true,
      errorCode: "NONE",
      errorMessage: null,
      aborted: false,
      adapterResult,
    });
    await this.transition("completed", turn);
    const feedbackStarted = Date.now();
    await this.emitFeedback(
      {
        type: "completed",
        sessionId: turn.utterance.sessionId,
        utteranceId: turn.utterance.utteranceId,
        result,
      },
      turn,
    );
    turn.feedbackMs = Date.now() - feedbackStarted;
    const completed = this.assembleResult(turn, {
      success: true,
      errorCode: "NONE",
      errorMessage: null,
      aborted: false,
      adapterResult,
    });
    await this.emitTelemetry(turn, "execute");
    return this.settle(turn, completed, false);
  }

  private async finishRejected(
    turn: TurnContext,
    reason: FailClosedReasonCode,
  ): Promise<TurnOutcome> {
    const result = this.assembleResult(turn, {
      success: false,
      errorCode: "REJECTED_BY_POLICY",
      errorMessage: reason,
      aborted: false,
    });
    await this.transition("rejected", turn);
    await this.emitFeedback(
      {
        type: "rejected",
        sessionId: turn.utterance.sessionId,
        utteranceId: turn.utterance.utteranceId,
        reason,
        envelope: turn.envelope,
        result,
      },
      turn,
    );
    await this.emitTelemetry(turn, "reject");
    return this.settle(turn, result, false);
  }

  private async finishCanceled(turn: TurnContext, message: string): Promise<TurnOutcome> {
    if (this.machine.getState() === "canceled") {
      return this.lastOutcome ?? this.canceledOutcome(turn.utterance);
    }
    this.clearConfirmTimer();
    this.pending = null;
    if (!turn.controller.signal.aborted) {
      turn.controller.abort();
    }
    const result = this.assembleResult(turn, {
      success: false,
      errorCode: "ABORTED",
      errorMessage: message,
      aborted: true,
    });
    if (this.machine.getState() !== "canceled") {
      this.machine.transition("canceled");
    }
    await this.emitFeedback(
      {
        type: "canceled",
        sessionId: turn.utterance.sessionId,
        utteranceId: turn.utterance.utteranceId,
        result,
      },
      turn,
    );
    await this.emitTelemetry(turn, "cancel");
    return this.settle(turn, result, false);
  }

  private async finishErrored(
    turn: TurnContext,
    errorCode: ActionErrorCode,
    message: string,
  ): Promise<TurnOutcome> {
    const result = this.assembleResult(turn, {
      success: false,
      errorCode,
      errorMessage: message,
      aborted: false,
    });
    if (this.machine.getState() !== "errored") {
      this.machine.transition("errored");
    }
    await this.emitFeedback(
      {
        type: "errored",
        sessionId: turn.utterance.sessionId,
        utteranceId: turn.utterance.utteranceId,
        result,
        message,
      },
      turn,
    );
    return this.settle(turn, result, false);
  }

  private async finishAdapterFailure(
    turn: TurnContext,
    adapterResult: AdapterActionResult,
  ): Promise<TurnOutcome> {
    if (adapterResult.aborted || adapterResult.errorCode === "ABORTED") {
      return this.finishCanceled(turn, adapterResult.errorMessage ?? "Action aborted.");
    }
    return this.finishErrored(
      turn,
      adapterResult.errorCode,
      adapterResult.errorMessage ?? "Adapter execution failed.",
    );
  }

  private async finishFromError(turn: TurnContext, error: unknown): Promise<TurnOutcome> {
    if (this.machine.getState() === "canceled" || this.machine.getState() === "completed") {
      return this.lastOutcome ?? this.canceledOutcome(turn.utterance);
    }
    if (turn.controller.signal.aborted || isAbortLike(error) || error instanceof RuntimeCanceledError) {
      return this.finishCanceled(turn, error instanceof Error ? error.message : "Turn canceled.");
    }
    if (error instanceof RuntimeTimeoutError) {
      return this.finishErrored(turn, "TIMEOUT", error.message);
    }
    if (error instanceof ProtocolValidationError) {
      return this.finishErrored(turn, "VALIDATION_FAILED", error.message);
    }
    if (error instanceof RuntimeError && error.code === "UNSUPPORTED_ACTION") {
      turn.envelope = rejectEnvelope({
        intentId: turn.intent?.intentId ?? "intent_unknown",
        snapshotId: turn.snapshot?.snapshotId ?? "snap_unknown",
        reason: "UNSUPPORTED_ACTION",
        envelope: turn.envelope,
        note: error.message,
      });
      return this.finishRejected(turn, "UNSUPPORTED_ACTION");
    }
    if (isAdapterError(error) && error.code === "ABORTED") {
      return this.finishCanceled(turn, error.message);
    }
    if (isAdapterError(error) && error.code === "TIMEOUT") {
      return this.finishErrored(turn, "TIMEOUT", error.message);
    }
    const message = error instanceof Error ? error.message : "Unknown runtime failure.";
    return this.finishErrored(turn, "ADAPTER_ERROR", message);
  }

  private assembleResult(
    turn: TurnContext,
    input: {
      success: boolean;
      errorCode: ActionErrorCode;
      errorMessage: string | null;
      aborted: boolean;
      adapterResult?: AdapterActionResult;
    },
  ): ActionResult {
    const snapshot = turn.snapshot;
    return buildActionResult({
      actionId: turn.actionId,
      sessionId: turn.utterance.sessionId,
      intentId: turn.intent?.intentId ?? "intent_unknown",
      success: input.success,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
      aborted: input.aborted,
      postAction: input.adapterResult?.postAction ?? {
        url: snapshot?.url ?? "about:blank",
        title: snapshot?.title ?? "",
        snapshotId: snapshot?.snapshotId ?? null,
        interactiveElementCount: snapshot?.elements.length ?? 0,
      },
      latency: completeLatency(turn.startedAt, {
        captureMs: turn.captureMs,
        matchMs: turn.matchMs,
        executeMs: turn.executeMs,
        feedbackMs: turn.feedbackMs,
      }),
    });
  }

  private async emitFeedback(event: FeedbackEvent, turn: TurnContext): Promise<void> {
    await this.feedbackSink.emit(event, this.context(turn));
  }

  private async emitTelemetry(turn: TurnContext, signal: TelemetrySignal): Promise<void> {
    if (!this.telemetryEnabled || !this.telemetrySink) {
      return;
    }
    this.eventSeq += 1;
    try {
      const event = buildTelemetryEvent({
        eventId: `evt_${turn.utterance.utteranceId}_${this.eventSeq}`,
        sessionId: turn.utterance.sessionId,
        timestamp: new Date().toISOString(),
        signal,
        intentId: turn.intent?.intentId ?? null,
        decision: turn.envelope?.decision ?? null,
        failClosedReason: turn.envelope?.failClosedReason ?? null,
        locale: turn.utterance.locale,
        utterance: turn.utterance.transcript.raw,
      });
      await this.telemetrySink.emit(event, this.context(turn));
    } catch {
      // Telemetry must never change pipeline decisions or leak invalid events.
    }
  }

  private settle(turn: TurnContext, result: ActionResult, confirmationRequired: boolean): TurnOutcome {
    const outcome = this.makeOutcome(turn, { confirmationRequired, result });
    this.lastOutcome = outcome;
    this.turn = null;
    const waiters = this.cancelWaiters;
    this.cancelWaiters = [];
    for (const waiter of waiters) {
      waiter(outcome);
    }
    return outcome;
  }

  private makeOutcome(
    turn: TurnContext,
    input: { confirmationRequired: boolean; result: ActionResult | null },
  ): TurnOutcome {
    return {
      state: this.machine.getState(),
      sessionId: turn.utterance.sessionId,
      utteranceId: turn.utterance.utteranceId,
      intent: turn.intent,
      snapshot: turn.snapshot,
      envelope: turn.envelope,
      result: input.result,
      confirmationRequired: input.confirmationRequired,
    };
  }

  private snapshotOutcome(utteranceId: string | null): TurnOutcome {
    return (
      this.lastOutcome ?? {
        state: this.machine.getState(),
        sessionId: this.sessionId,
        utteranceId,
        intent: null,
        snapshot: null,
        envelope: null,
        result: null,
        confirmationRequired: this.machine.getState() === "awaiting_confirmation",
      }
    );
  }

  private canceledOutcome(utterance: VoiceInput): TurnOutcome {
    if (this.lastOutcome?.state === "canceled") {
      return this.lastOutcome;
    }
    const result = buildActionResult({
      actionId: `act_${utterance.utteranceId}_cancel`,
      sessionId: utterance.sessionId,
      intentId: "intent_unknown",
      success: false,
      errorCode: "ABORTED",
      errorMessage: "Turn canceled by voice barge-in.",
      aborted: true,
      postAction: {
        url: "about:blank",
        title: "",
        snapshotId: null,
        interactiveElementCount: 0,
      },
      latency: { captureMs: 0, matchMs: 0, executeMs: 0, feedbackMs: 0, totalMs: 0 },
    });
    return {
      state: "canceled",
      sessionId: utterance.sessionId,
      utteranceId: utterance.utteranceId,
      intent: null,
      snapshot: null,
      envelope: null,
      result,
      confirmationRequired: false,
    };
  }

  private failValidation(input: VoiceInput, error: unknown): TurnOutcome {
    const message = error instanceof Error ? error.message : "Invalid VoiceInput.";
    const result = buildActionResult({
      actionId: "act_invalid",
      sessionId: typeof input?.sessionId === "string" && input.sessionId.length > 0 ? input.sessionId : "sess_invalid",
      intentId: "intent_unknown",
      success: false,
      errorCode: "VALIDATION_FAILED",
      errorMessage: message,
      aborted: false,
      postAction: {
        url: "about:blank",
        title: "",
        snapshotId: null,
        interactiveElementCount: 0,
      },
      latency: { captureMs: 0, matchMs: 0, executeMs: 0, feedbackMs: 0, totalMs: 0 },
    });
    return {
      state: "errored",
      sessionId: result.sessionId,
      utteranceId: typeof input?.utteranceId === "string" ? input.utteranceId : null,
      intent: null,
      snapshot: null,
      envelope: null,
      result,
      confirmationRequired: false,
    };
  }

  private shouldSkipToggle(
    intent: IntentIR,
    snapshot: DOMSnapshot | null,
    elementId: string | null,
  ): boolean {
    const desired = intent.parameters.desiredChecked;
    if (typeof desired !== "boolean" || !snapshot || !elementId) {
      return false;
    }
    const element = snapshot.elements.find((item) => item.elementId === elementId);
    if (!element) {
      return false;
    }
    const role = element.role.trim().toLowerCase();
    if (role !== "switch" && role !== "checkbox") {
      return false;
    }
    const checked =
      (element.attributes["aria-checked"] ?? element.attributes.checked ?? "").trim().toLowerCase() === "true" ||
      element.attributes.checked === "";
    return checked === desired;
  }

  private isAdapterActionSupported(intent: IntentIR): boolean {
    return isAdapterActionVerb(intent.action) && hasAction(this.adapter.getCapabilities(), intent.action);
  }

  private clearConfirmTimer(): void {
    if (this.confirmTimer) {
      clearTimeout(this.confirmTimer);
      this.confirmTimer = null;
    }
  }
}
