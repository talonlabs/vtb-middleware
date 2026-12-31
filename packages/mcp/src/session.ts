import {
  applyConfidenceGate,
  applyFinalDecisionPolicy,
  VoiceBrowserRuntime,
  type FeedbackSink,
  type IntentNormalizer,
  type TurnOutcome,
} from "@talonlabs/core";
import { matchIntent } from "@talonlabs/matcher";
import type { BrowserAdapter } from "@talonlabs/adapter-spi";
import type { DOMSnapshot, IntentIR } from "@talonlabs/protocol";
import {
  ImmediateDeclineApprovalProvider,
  LocalApprovalProvider,
  type ApprovalProvider,
} from "./approval.js";
import { GuardedBrowserAdapter, SessionQuarantineError } from "./guarded-adapter.js";
import { buildStructuredIntent } from "./intent.js";
import {
  buildObservation,
  INVALID_CURSOR,
  InvalidCursorError,
  pageFingerprint,
  type Observation,
} from "./observe.js";
import { redactUrl, TraceRecorder } from "./trace.js";
import { assertUrlAllowed, normalizeAllowedOrigins, OriginPolicyError } from "./origin.js";
import { createAgentDecisionPolicy, type AgentMode } from "./policy.js";
import { assertStrictQaTraceReady, parseSafetyPreset, type SafetyPreset } from "./presets.js";
import { candidatesFromEnvelope, targetFromEnvelope } from "./result.js";
import type { ActInput, CancelInput, ObserveInput, StatusInput, VtbMcpResult } from "./schemas.js";

const SESSION_LIMIT = 1_000;
const OBSERVATION_LIMIT = 20;
const MCP_CONFIRM_MS = 60_000;

export interface VtbMcpSessionOptions {
  adapter: BrowserAdapter;
  allowedOrigins: string[];
  mode?: AgentMode;
  preset?: SafetyPreset;
  headless?: boolean;
  approval?: ApprovalProvider;
  sessionId?: string;
  confirmTimeoutMs?: number;
  traceFile?: string;
}

interface StoredRequest {
  inputKey: string;
  result: VtbMcpResult | null;
  pending: Promise<VtbMcpResult> | null;
}

class NoopFeedbackSink implements FeedbackSink {
  async emit(): Promise<void> {}
}

export class VtbMcpSession {
  readonly sessionId: string;
  private readonly allowedOrigins: string[];
  private readonly mode: AgentMode;
  private readonly preset: SafetyPreset | undefined;
  private readonly approval: ApprovalProvider;
  private readonly ownsApproval: boolean;
  private readonly guarded: GuardedBrowserAdapter;
  private readonly runtime: VoiceBrowserRuntime;
  private readonly pendingIntents = new Map<string, IntentIR>();
  private readonly requests = new Map<string, StoredRequest>();
  private readonly observations: DOMSnapshot[] = [];
  private connected = false;
  private closed = false;
  private lock: Promise<void> = Promise.resolve();
  private busy = false;
  private activeRequestId: string | null = null;
  private awaitingRequestId: string | null = null;
  private sequence = 0;
  private readonly confirmTimeoutMs: number;
  private approvalAbort: AbortController | null = null;
  private readonly trace: TraceRecorder | null;
  private observeCache: { snapshot: DOMSnapshot; fingerprint: string } | null = null;

  constructor(options: VtbMcpSessionOptions) {
    this.sessionId = options.sessionId ?? `sess_mcp_${Math.random().toString(36).slice(2, 10)}`;
    this.allowedOrigins = normalizeAllowedOrigins(options.allowedOrigins);
    this.mode = options.mode ?? "guarded";
    this.preset = options.preset === undefined ? undefined : parseSafetyPreset(options.preset);
    assertStrictQaTraceReady(this.preset, options.traceFile);
    this.ownsApproval = options.approval === undefined;
    this.approval = options.approval ?? new LocalApprovalProvider();
    this.confirmTimeoutMs = options.confirmTimeoutMs ?? MCP_CONFIRM_MS;
    this.trace = options.traceFile ? new TraceRecorder(options.traceFile) : null;
    this.guarded = new GuardedBrowserAdapter(
      options.adapter,
      this.allowedOrigins,
      options.headless !== false,
    );

    const intents = this.pendingIntents;
    const normalizer: IntentNormalizer = {
      async normalize(input) {
        const intent = intents.get(input.utteranceId);
        if (!intent) {
          throw new Error("Structured intent is missing for this request.");
        }
        return intent;
      },
    };

    this.runtime = new VoiceBrowserRuntime({
      adapter: this.guarded,
      intentNormalizer: normalizer,
      elementMatcher: {
        async match(intent, snapshot) {
          const context = typeof intent.parameters.context === "string" ? intent.parameters.context : undefined;
          return matchIntent(intent, snapshot, context ? { context } : {});
        },
      },
      feedbackSink: new NoopFeedbackSink(),
      sessionId: this.sessionId,
      preserveTypedValues: true,
      finalDecisionPolicy: createAgentDecisionPolicy(this.mode, this.preset),
      timeouts: { confirmMs: this.confirmTimeoutMs + 1_000 },
    });
  }

  async observe(input: ObserveInput): Promise<Observation | VtbMcpResult> {
    const blocked = this.busyResult();
    if (blocked) {
      return blocked;
    }
    this.busy = true;
    return this.withLock(async () => {
      try {
        await this.ensureConnected();
        const fresh = await this.guarded.captureSnapshot({ sessionId: this.sessionId });
        const fingerprint = pageFingerprint(fresh);
        if (input.cursor) {
          if (!this.observeCache || this.observeCache.fingerprint !== fingerprint) {
            this.observeCache = { snapshot: fresh, fingerprint };
            this.rememberObservation(fresh);
            this.trace?.write({
              type: "observe",
              snapshotId: fresh.snapshotId,
              url: redactUrl(fresh.url),
              title: fresh.title,
              status: "error",
              reason: INVALID_CURSOR,
            });
            return { status: "error", reason: INVALID_CURSOR };
          }
        } else {
          this.observeCache = { snapshot: fresh, fingerprint };
        }
        const snapshot = this.observeCache?.snapshot ?? fresh;
        this.rememberObservation(snapshot);
        const observation = buildObservation({
          snapshot,
          capabilities: this.guarded.getCapabilities(),
          sessionState: this.runtime.getState(),
          query: input,
        });
        this.trace?.write({
          type: "observe",
          snapshotId: observation.snapshotId,
          url: redactUrl(observation.url),
          title: observation.title,
          elementCount: observation.elements.length,
        });
        return observation;
      } catch (error) {
        if (error instanceof InvalidCursorError) {
          return { status: "error", reason: INVALID_CURSOR };
        }
        return this.errorResult(undefined, error);
      }
    });
  }

  async act(input: ActInput): Promise<VtbMcpResult> {
    const inputKey = JSON.stringify(input);
    const existing = this.requests.get(input.requestId);
    if (existing) {
      if (existing.inputKey !== inputKey) {
        return {
          requestId: input.requestId,
          status: "error",
          reason: "REQUEST_ID_CONFLICT",
        };
      }
      if (existing.result) {
        return existing.result;
      }
      if (existing.pending) {
        return existing.pending;
      }
    }

    if (this.requests.size >= SESSION_LIMIT) {
      return {
        requestId: input.requestId,
        status: "rejected",
        reason: "SESSION_LIMIT",
      };
    }

    const blocked = this.busyResult(input.requestId);
    if (blocked) {
      return blocked;
    }

    this.busy = true;
    this.activeRequestId = input.requestId;
    const pending = this.withLock(() => this.runAct(input));
    this.requests.set(input.requestId, { inputKey, result: null, pending });
    const result = await pending;
    this.requests.set(input.requestId, { inputKey, result, pending: null });
    return result;
  }

  async status(input: StatusInput): Promise<VtbMcpResult> {
    const waitMs = input.waitMs ?? 0;
    const started = Date.now();
    while (true) {
      const stored = this.requests.get(input.requestId);
      if (!stored) {
        return {
          requestId: input.requestId,
          status: "error",
          reason: "UNKNOWN_REQUEST",
        };
      }
      if (stored.result) {
        return stored.result;
      }
      if (this.awaitingRequestId === input.requestId) {
        const pendingResult: VtbMcpResult = {
          requestId: input.requestId,
          status: "confirmation_required",
          decision: "confirm",
          reason: "Waiting for out-of-band human approval.",
        };
        if (waitMs === 0 || Date.now() - started >= waitMs) {
          return pendingResult;
        }
      }
      if (waitMs === 0 || Date.now() - started >= waitMs) {
        return {
          requestId: input.requestId,
          status: "error",
          reason: "BUSY",
        };
      }
      await delay(25);
    }
  }

  async cancel(input: CancelInput): Promise<VtbMcpResult> {
    const stored = this.requests.get(input.requestId);
    if (!stored) {
      return {
        requestId: input.requestId,
        status: "error",
        reason: "UNKNOWN_REQUEST",
      };
    }
    if (stored.result && stored.result.status !== "confirmation_required") {
      return {
        requestId: input.requestId,
        status: stored.result.status === "executed" ? "executed" : "canceled",
        reason:
          stored.result.status === "executed"
            ? "The browser already completed this action."
            : stored.result.reason,
      };
    }
    if (this.activeRequestId !== input.requestId && this.awaitingRequestId !== input.requestId) {
      return stored.result ?? {
        requestId: input.requestId,
        status: "canceled",
        reason: "Request is not active.",
      };
    }
    this.approvalAbort?.abort();
    await this.runtime.cancel("explicit_cancel");
    const result: VtbMcpResult = {
      requestId: input.requestId,
      status: "canceled",
      reason: "Canceled by vtb_cancel.",
    };
    this.requests.set(input.requestId, {
      inputKey: stored.inputKey,
      result,
      pending: null,
    });
    this.awaitingRequestId = null;
    return result;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.approvalAbort?.abort();
    try {
      await this.runtime.cancel("explicit_cancel");
    } catch {
      // Shutdown still closes the adapter.
    }
    if (this.connected) {
      await this.runtime.disconnect();
      this.connected = false;
    }
    if (this.ownsApproval) {
      await this.approval.close();
    } else {
      await this.approval.close();
    }
  }

  private async runAct(input: ActInput): Promise<VtbMcpResult> {
    const started = Date.now();
    const blocked = this.busyResult(input.requestId);
    if (blocked) {
      return blocked;
    }
    this.activeRequestId = input.requestId;
    this.busy = true;
    try {
      await this.ensureConnected();
      if (input.action.type === "navigate") {
        assertUrlAllowed(input.action.url, this.allowedOrigins);
      }
      if (input.snapshotId && !this.observations.some((item) => item.snapshotId === input.snapshotId)) {
        return {
          requestId: input.requestId,
          status: "rejected",
          reason: "STALE_SNAPSHOT",
          latencyMs: Date.now() - started,
        };
      }

      const built = buildStructuredIntent({
        sessionId: this.sessionId,
        requestId: input.requestId,
        action: input.action,
      });
      built.voice.sequence = ++this.sequence;
      this.pendingIntents.set(input.requestId, built.intent);

      if (input.dryRun === true) {
        const preview = await this.preview(input, built.intent, started);
        this.recordAct(input, preview);
        return preview;
      }

      const outcome = await this.runtime.handleVoiceInput({
        ...built.voice,
        sequence: this.sequence,
      });
      if (outcome.confirmationRequired) {
        const pending = await this.awaitApproval(input, outcome, started);
        this.recordAct(input, pending);
        return pending;
      }
      const result = this.fromOutcome(input.requestId, outcome, started);
      this.recordAct(input, result);
      return result;
    } catch (error) {
      const result = this.errorResult(input.requestId, error, started);
      this.recordAct(input, result);
      return result;
    } finally {
      this.pendingIntents.delete(input.requestId);
      this.activeRequestId = null;
      this.busy = false;
    }
  }

  private async preview(input: ActInput, intent: IntentIR, started: number): Promise<VtbMcpResult> {
    const snapshot = await this.guarded.captureSnapshot({ sessionId: this.sessionId });
    this.rememberObservation(snapshot);
    const context = typeof intent.parameters.context === "string" ? intent.parameters.context : undefined;
    const raw = matchIntent(intent, snapshot, context ? { context } : {});
    let envelope = applyConfidenceGate(intent, raw, snapshot.snapshotId, snapshot);
    envelope = applyFinalDecisionPolicy(createAgentDecisionPolicy(this.mode, this.preset), {
      intent,
      snapshot,
      envelope,
    });
    return {
      requestId: input.requestId,
      status: envelope.decision === "reject" ? "rejected" : "preview",
      decision: envelope.decision,
      reason: envelope.failClosedReason ?? envelope.policyNotes.at(-1),
      target: targetFromEnvelope(envelope, snapshot),
      confidence: envelope.calibratedScore,
      candidates: envelope.decision === "reject" ? candidatesFromEnvelope(envelope, snapshot) : undefined,
      page: { url: snapshot.url, title: snapshot.title },
      latencyMs: Date.now() - started,
    };
  }

  private async awaitApproval(
    input: ActInput,
    outcome: TurnOutcome,
    started: number,
  ): Promise<VtbMcpResult> {
    this.awaitingRequestId = input.requestId;
    const pending = this.runtime.getPendingConfirmation();
    const snapshot = pending?.snapshot ?? outcome.snapshot;
    const envelope = pending?.envelope ?? outcome.envelope;
    const target = targetFromEnvelope(envelope, snapshot) ?? {
      role: "unknown",
      name: input.action.type === "navigate" ? input.action.url : "unknown",
    };
    const controller = new AbortController();
    this.approvalAbort = controller;
    const timer = setTimeout(() => controller.abort(), this.confirmTimeoutMs);
    try {
      const decision = await this.approval.request(
        {
          requestId: input.requestId,
          sessionId: this.sessionId,
          action: input.action.type,
          value:
            input.action.type === "type"
              ? input.action.text
              : input.action.type === "select"
                ? input.action.value
                : undefined,
          target,
          url: snapshot?.url ?? "about:blank",
          expiresAt: new Date(Date.now() + this.confirmTimeoutMs).toISOString(),
        },
        controller.signal,
      );
      if (decision !== "approved") {
        const declined = await this.safeDecline();
        const unavailable = this.approval instanceof ImmediateDeclineApprovalProvider;
        const expired = controller.signal.aborted;
        return {
          requestId: input.requestId,
          status: unavailable ? "rejected" : "canceled",
          decision: "confirm",
          reason: unavailable
            ? "CONFIRMATION_UNAVAILABLE"
            : expired
              ? "CONFIRMATION_EXPIRED"
              : "Human declined confirmation.",
          target,
          page: declined?.result
            ? { url: declined.result.postAction.url, title: declined.result.postAction.title }
            : undefined,
          latencyMs: Date.now() - started,
        };
      }
      const stale = await this.approvalIsStale(snapshot, envelope);
      if (stale) {
        await this.safeDecline();
        return {
          requestId: input.requestId,
          status: "rejected",
          decision: "confirm",
          reason: "STALE_SNAPSHOT",
          target,
          latencyMs: Date.now() - started,
        };
      }
      const confirmed = await this.runtime.confirm();
      return this.fromOutcome(input.requestId, confirmed, started);
    } finally {
      clearTimeout(timer);
      this.approvalAbort = null;
      this.awaitingRequestId = null;
    }
  }

  private fromOutcome(requestId: string, outcome: TurnOutcome, started: number): VtbMcpResult {
    if (outcome.snapshot) {
      this.rememberObservation(outcome.snapshot);
    }
    if (outcome.state === "completed") {
      return {
        requestId,
        status: "executed",
        decision: "execute",
        target: targetFromEnvelope(outcome.envelope, outcome.snapshot),
        confidence: outcome.envelope?.calibratedScore,
        page: outcome.result
          ? { url: outcome.result.postAction.url, title: outcome.result.postAction.title }
          : undefined,
        latencyMs: Date.now() - started,
      };
    }
    if (outcome.state === "canceled") {
      return {
        requestId,
        status: "canceled",
        reason: outcome.result?.errorMessage ?? "canceled",
        latencyMs: Date.now() - started,
      };
    }
    if (outcome.state === "rejected") {
      return {
        requestId,
        status: "rejected",
        decision: "reject",
        reason: outcome.envelope?.failClosedReason ?? outcome.result?.errorMessage ?? "rejected",
        confidence: outcome.envelope?.calibratedScore,
        candidates: candidatesFromEnvelope(outcome.envelope, outcome.snapshot),
        page: outcome.snapshot ? { url: outcome.snapshot.url, title: outcome.snapshot.title } : undefined,
        latencyMs: Date.now() - started,
      };
    }
    return {
      requestId,
      status: "error",
      reason: outcome.result?.errorMessage ?? "Execution failed.",
      latencyMs: Date.now() - started,
    };
  }

  private busyResult(requestId?: string): VtbMcpResult | null {
    if (this.awaitingRequestId && this.awaitingRequestId !== requestId) {
      return {
        requestId,
        status: "rejected",
        reason: "CONFIRMATION_PENDING",
      };
    }
    if ((this.busy || this.activeRequestId) && this.activeRequestId !== requestId) {
      return {
        requestId,
        status: "rejected",
        reason: this.awaitingRequestId ? "CONFIRMATION_PENDING" : "BUSY",
      };
    }
    return null;
  }

  private async safeDecline(): Promise<TurnOutcome | null> {
    try {
      return await this.runtime.decline();
    } catch {
      try {
        await this.runtime.cancel("explicit_cancel");
      } catch {
        // The runtime may already have left awaiting_confirmation.
      }
      return null;
    }
  }

  private async approvalIsStale(
    snapshot: DOMSnapshot | null,
    envelope: TurnOutcome["envelope"],
  ): Promise<boolean> {
    if (!snapshot) {
      return true;
    }
    const fresh = await this.guarded.captureSnapshot({ sessionId: this.sessionId });
    if (fresh.url !== snapshot.url) {
      return true;
    }
    const selectedId = envelope?.selectedCandidate?.elementId;
    if (!selectedId) {
      return false;
    }
    const previous = snapshot.elements.find((element) => element.elementId === selectedId);
    const current = fresh.elements.find((element) => element.elementId === selectedId);
    if (!previous || !current) {
      return true;
    }
    if (previous.accessibleName !== current.accessibleName) {
      return true;
    }
    const previousDomId = previous.attributes.id ?? "";
    const currentDomId = current.attributes.id ?? "";
    if (previousDomId !== currentDomId) {
      return true;
    }
    return false;
  }

  private async ensureConnected(): Promise<void> {
    if (this.closed) {
      throw new Error("Session is closed.");
    }
    if (!this.connected) {
      await this.runtime.connect();
      this.connected = true;
    }
  }

  private rememberObservation(snapshot: DOMSnapshot): void {
    this.observations.push(snapshot);
    if (this.observations.length > OBSERVATION_LIMIT) {
      this.observations.shift();
    }
  }

  private recordAct(input: ActInput, result: VtbMcpResult): void {
    if (!this.trace) {
      return;
    }
    const action = input.action;
    const observed = result.target;
    const requestedTarget =
      action.type !== "navigate" && action.target
        ? {
            name: action.target.name,
            ...(action.target.role ? { role: action.target.role } : {}),
            ...(action.target.context ? { context: action.target.context } : {}),
          }
        : undefined;
    const target = observed
      ? {
          name: observed.name,
          role: observed.role,
          ...(observed.context ? { context: observed.context } : {}),
        }
      : requestedTarget;
    const description = target?.name ? `${action.type} ${target.name}` : action.type;
    this.trace.write({
      type: "act",
      requestId: input.requestId,
      action: action.type,
      description,
      ...(target ? { target } : {}),
      ...(action.type === "scroll" ? { direction: action.direction } : {}),
      ...(action.type === "navigate" ? { url: redactUrl(action.url) } : {}),
      ...(result.page?.url ? { url: redactUrl(result.page.url) } : {}),
      status: result.status,
      ...(result.reason ? { reason: result.reason } : {}),
    });
  }

  private errorResult(requestId: string | undefined, error: unknown, started?: number): VtbMcpResult {
    const reason =
      error instanceof OriginPolicyError || error instanceof SessionQuarantineError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Unknown error";
    return {
      requestId,
      status: error instanceof OriginPolicyError || error instanceof SessionQuarantineError ? "rejected" : "error",
      reason,
      latencyMs: started ? Date.now() - started : undefined,
    };
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release: () => void = () => {};
    const previous = this.lock;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    this.busy = true;
    try {
      return await fn();
    } finally {
      if (!this.awaitingRequestId) {
        this.busy = false;
      }
      release();
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export { ImmediateDeclineApprovalProvider };
