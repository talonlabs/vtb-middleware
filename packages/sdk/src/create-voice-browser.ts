import { matchIntent } from "@talonlabs/matcher";
import type { TelemetryEvent, VoiceInput } from "@talonlabs/protocol";
import {
  VoiceBrowserRuntime,
  type ElementMatcher,
  type PluginContext,
  type TelemetrySink,
  type TurnOutcome,
} from "@talonlabs/core";
import { resolveAdapter } from "./adapters.js";
import { SdkError } from "./errors.js";
import { ObservingFeedbackSink, SdkFeedbackSink } from "./feedback.js";
import { createSdkIntentNormalizer } from "./intent-normalizer.js";
import { classifySpokenResolution } from "./phrases.js";
import { SessionMemory } from "./session-memory.js";
import { createVoiceStreamSession } from "./stream-session.js";
import type {
  CreateStreamOptions,
  CreateVoiceBrowserOptions,
  SpeakOptions,
  VoiceBrowser,
  VoiceStreamSession,
  VoiceTurnResult,
} from "./types.js";
import { buildVoiceInput } from "./voice-input.js";

function defaultMatcher(): ElementMatcher {
  return {
    async match(intent, snapshot) {
      return matchIntent(intent, snapshot);
    },
  };
}

function isVoiceInput(value: string | VoiceInput): value is VoiceInput {
  return typeof value !== "string";
}

class HookTelemetrySink implements TelemetrySink {
  constructor(private readonly onTelemetry: (event: TelemetryEvent) => void) {}

  async emit(event: TelemetryEvent, _context: PluginContext): Promise<void> {
    this.onTelemetry(event);
  }
}

export async function createVoiceBrowser(
  options: CreateVoiceBrowserOptions = {},
): Promise<VoiceBrowser> {
  const sessionId = options.sessionId ?? `sess_sdk_${Math.random().toString(36).slice(2, 10)}`;
  const resolved = await resolveAdapter(options);
  const memory = new SessionMemory(sessionId);
  const sdkFeedback = new SdkFeedbackSink();
  const innerSink = options.feedbackSink ?? sdkFeedback;
  const feedbackSink = new ObservingFeedbackSink(innerSink, sdkFeedback, {
    onStateChange: options.onStateChange,
  });
  const runtime = new VoiceBrowserRuntime({
    adapter: resolved.adapter,
    intentNormalizer:
      options.intentNormalizer ??
      createSdkIntentNormalizer(memory, {
        captureSnapshot: async () => {
          try {
            return await resolved.adapter.captureSnapshot({ sessionId });
          } catch {
            return null;
          }
        },
      }),
    elementMatcher: options.elementMatcher ?? defaultMatcher(),
    feedbackSink,
    telemetrySink: options.onTelemetry ? new HookTelemetrySink(options.onTelemetry) : undefined,
    telemetryEnabled: Boolean(options.onTelemetry),
    timeouts: options.timeouts,
    sessionId,
  });

  let closed = false;
  let connected = false;
  let abortListener: (() => void) | null = null;
  let pendingConfirmationId: string | null = null;
  let activeStream: VoiceStreamSession | null = null;

  const ensureOpen = (): void => {
    if (closed) {
      throw new SdkError("CLOSED", "Voice browser session is closed.");
    }
  };

  const seedUrl = async (): Promise<void> => {
    try {
      const snapshot = await resolved.adapter.captureSnapshot({ sessionId });
      memory.observeUrl(snapshot.url);
    } catch {
      // URL history is best-effort; navigation still works without a seed snapshot.
    }
  };

  const ensureConnected = async (): Promise<void> => {
    ensureOpen();
    if (!connected) {
      await runtime.connect();
      connected = true;
      await seedUrl();
    }
  };

  const syncPendingConfirmationId = (): string | null => {
    const pending = runtime.getPendingConfirmation();
    const awaiting = runtime.getState() === "awaiting_confirmation" && pending !== null;
    if (!awaiting) {
      pendingConfirmationId = null;
    } else if (!pendingConfirmationId) {
      pendingConfirmationId = `cfm_${pending.utterance.utteranceId}`;
    }
    memory.setPendingConfirmationId(pendingConfirmationId);
    return pendingConfirmationId;
  };

  const wrapOutcome = (utterance: string, outcome: TurnOutcome): VoiceTurnResult => {
    memory.observeUrl(outcome.result?.postAction.url ?? outcome.snapshot?.url ?? null);
    const spoken = sdkFeedback.lastSpoken();
    syncPendingConfirmationId();
    const result: VoiceTurnResult = {
      ...outcome,
      utterance,
      spoken: spoken?.spoken ?? null,
      feedback: spoken,
      pendingConfirmationId,
    };
    if (spoken) {
      options.onFeedback?.(spoken, result);
      options.onSpeech?.(spoken.spoken, result);
    }
    return result;
  };

  const clearAbortListener = (): void => {
    if (abortListener) {
      abortListener();
      abortListener = null;
    }
  };

  const attachSignal = (signal?: AbortSignal): void => {
    clearAbortListener();
    if (!signal) {
      return;
    }
    if (signal.aborted) {
      void runtime.cancel("explicit_cancel");
      return;
    }
    const onAbort = () => {
      void runtime.cancel("user_speech");
    };
    signal.addEventListener("abort", onAbort, { once: true });
    abortListener = () => {
      signal.removeEventListener("abort", onAbort);
    };
  };

  if (options.autoConnect !== false) {
    await runtime.connect();
    connected = true;
    await seedUrl();
  }

  const browser: VoiceBrowser = {
    sessionId,
    adapter: resolved.adapter,
    adapterId: resolved.adapter.getCapabilities().adapterId,
    async speak(utterance, speakOptions: SpeakOptions = {}) {
      await ensureConnected();
      const raw = isVoiceInput(utterance) ? utterance.transcript.raw : utterance;
      if (!isVoiceInput(utterance) && raw.trim().length === 0) {
        throw new SdkError("INVALID_UTTERANCE", "Utterance text must not be empty.");
      }

      if (runtime.getState() === "awaiting_confirmation") {
        const resolution = classifySpokenResolution(raw);
        if (resolution === "confirm") {
          const outcome = await runtime.confirm();
          memory.record(raw, outcome);
          return wrapOutcome(raw, outcome);
        }
        if (resolution === "cancel") {
          const outcome = await runtime.decline();
          memory.record(raw, outcome);
          return wrapOutcome(raw, outcome);
        }
      }

      const sequence = memory.nextSequence();
      let input: VoiceInput;
      try {
        input = isVoiceInput(utterance)
          ? utterance
          : buildVoiceInput({
              sessionId,
              utteranceId: `utt_${sequence}`,
              sequence,
              raw,
              localeHint: speakOptions.localeHint,
            });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid utterance.";
        throw new SdkError("INVALID_UTTERANCE", message);
      }

      sdkFeedback.setLocale(input.locale);
      feedbackSink.setLocale(input.locale);
      attachSignal(speakOptions.signal);
      try {
        if (speakOptions.signal?.aborted) {
          await runtime.cancel("explicit_cancel");
        }
        const outcome = await runtime.handleVoiceInput(input);
        memory.record(raw, outcome);
        return wrapOutcome(raw, outcome);
      } finally {
        clearAbortListener();
      }
    },
    async confirm() {
      await ensureConnected();
      if (runtime.getState() !== "awaiting_confirmation") {
        throw new SdkError("CONFIRMATION_NOT_PENDING", "No confirmation is pending.");
      }
      const outcome = await runtime.confirm();
      memory.record("confirm", outcome);
      return wrapOutcome("confirm", outcome);
    },
    async cancel() {
      await ensureConnected();
      if (runtime.getState() === "awaiting_confirmation") {
        const outcome = await runtime.decline();
        memory.record("cancel", outcome);
        return wrapOutcome("cancel", outcome);
      }
      await runtime.cancel("explicit_cancel");
      const state = runtime.getState();
      const outcome: TurnOutcome = {
        state,
        sessionId,
        utteranceId: null,
        intent: null,
        snapshot: null,
        envelope: null,
        result: null,
        confirmationRequired: false,
      };
      memory.record("cancel", outcome);
      return wrapOutcome("cancel", outcome);
    },
    async abort(reason = "explicit_cancel") {
      ensureOpen();
      await runtime.cancel(reason);
      syncPendingConfirmationId();
    },
    createStream(streamOptions: CreateStreamOptions = {}) {
      ensureOpen();
      if (activeStream && !activeStream.isClosed()) {
        void activeStream.close();
      }
      activeStream = createVoiceStreamSession(browser, streamOptions, {
        isBrowserClosed: () => closed,
      });
      return activeStream;
    },
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      clearAbortListener();
      pendingConfirmationId = null;
      memory.setPendingConfirmationId(null);
      if (activeStream) {
        await activeStream.close();
        activeStream = null;
      }
      try {
        await runtime.disconnect();
      } finally {
        connected = false;
      }
    },
    getState() {
      return runtime.getState();
    },
    getPendingConfirmation() {
      return runtime.getPendingConfirmation();
    },
    getPendingConfirmationId() {
      return syncPendingConfirmationId();
    },
    getSessionState() {
      syncPendingConfirmationId();
      return memory.snapshot();
    },
  };

  return browser;
}
