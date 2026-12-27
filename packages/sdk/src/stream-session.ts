import type { Locale, VoiceInput } from "@talonlabs/protocol";
import {
  MockAsrProvider,
  VoiceTurnController,
  detectLanguage,
  normalizeTranscript,
  type AsrEvent,
  type AsrProvider,
  type TtsProvider,
} from "@talonlabs/voice-io";
import {
  applyAsrContextPrompt,
  buildDomAsrContextPrompt,
  supportsAsrContextPrompt,
} from "./asr-context-prompt.js";
import { SdkError } from "./errors.js";
import { dedupeRestartedAsrTranscript } from "./spoken-language.js";
import { bilingualAsrFallback } from "./asr-fallback.js";
import type {
  CreateStreamOptions,
  StreamBargeInEvent,
  StreamPartialEvent,
  StreamTranscriptMeta,
  VoiceBrowser,
  VoiceStreamSession,
  VoiceTurnResult,
} from "./types.js";

function isTurnInFlight(browser: VoiceBrowser): boolean {
  const state = browser.getState();
  return state === "normalizing" || state === "matching" || state === "executing";
}

function ttsIsSpeaking(tts: TtsProvider | undefined): boolean {
  if (!tts) {
    return false;
  }
  return tts.speaking || tts.isSpeaking();
}

export function createVoiceStreamSession(
  browser: VoiceBrowser,
  options: CreateStreamOptions,
  hooks: { isBrowserClosed: () => boolean },
): VoiceStreamSession {
  const asr = new MockAsrProvider({ id: `sdk-stream-${browser.sessionId}` });
  const controller = new VoiceTurnController({
    sessionId: browser.sessionId,
    asr,
  });

  let closed = false;
  let started = false;
  let ttsActive = false;
  let turnGeneration = 0;
  let sequence = 0;
  let lastPartial: StreamPartialEvent | null = null;
  let latestStreaming: VoiceInput | null = null;
  let bargeInWait: Promise<void> = Promise.resolve();
  let startWait: Promise<void> | null = null;
  let unsubscribeExternalEvent: (() => void) | null = null;
  let unsubscribeExternalError: (() => void) | null = null;
  const finalWaiters: Array<{
    resolve: (result: VoiceTurnResult) => void;
    reject: (error: unknown) => void;
  }> = [];

  const ensureOpen = (): void => {
    if (closed || hooks.isBrowserClosed()) {
      throw new SdkError("CLOSED", "Voice stream session is closed.");
    }
  };

  const emitError = (error: unknown): Error => {
    const wrapped = error instanceof Error ? error : new Error(String(error));
    options.onError?.(wrapped);
    return wrapped;
  };

  const refreshAsrContextPrompt = async (provider: AsrProvider): Promise<void> => {
    if (options.domAsrContext === false || !supportsAsrContextPrompt(provider)) {
      return;
    }
    try {
      const snapshot = await browser.adapter.captureSnapshot({ sessionId: browser.sessionId });
      const prompt = buildDomAsrContextPrompt(snapshot);
      applyAsrContextPrompt(provider, prompt);
    } catch {
      // Snapshot/context refresh is best-effort and must not break streaming.
    }
  };

  const attachExternalAsr = (provider: AsrProvider): void => {
    provider.setFallbackPolicy?.(options.bilingualAsrFallback === false ? null : bilingualAsrFallback);
    unsubscribeExternalEvent = provider.onEvent((event: AsrEvent) => {
      if (closed) {
        return;
      }
      try {
        // Energy-frame barge-in: react to VAD speech onset before Whisper HTTP.
        if (event.type === "speech_start") {
          syncActivity();
          // Provider already gated onset at its own energy threshold (often
          // << controller VAD default 0.5). Force a high frame energy so the
          // turn controller treats this as immediate interruptible speech.
          controller.pushVadFrame({
            energy: 1,
            timestampMs: Date.parse(event.timestamp) || Date.now(),
          });
          return;
        }

        const transcript = event.transcript.trim();
        if (transcript.length === 0) {
          return;
        }
        const normalizedTranscript =
          event.type === "final" ? dedupeRestartedAsrTranscript(transcript) : transcript;
        syncActivity();
        if (event.type === "partial") {
          asr.emitPartial({
            transcript: normalizedTranscript,
            locale: event.locale,
            confidence: event.confidence,
            timestamp: event.timestamp,
          });
          void bargeInWait.then(() =>
            toPartialEvent({
              text: normalizedTranscript,
              locale: event.locale ?? latestStreaming?.locale,
              confidence: event.confidence,
              utteranceId: latestStreaming?.utteranceId ?? `utt_partial_${sequence + 1}`,
            }),
          );
          return;
        }
        asr.emitFinal({
          transcript: normalizedTranscript,
          locale: event.locale,
          confidence: event.confidence,
          timestamp: event.timestamp,
        });
      } catch (error) {
        emitError(error);
      }
    });
    unsubscribeExternalError = provider.onError((error) => {
      emitError(error);
    });
  };

  const ensureStarted = async (): Promise<void> => {
    ensureOpen();
    if (started) {
      return;
    }
    if (!startWait) {
      startWait = (async () => {
        await controller.start();
        if (options.asr) {
          // Attach listeners and start PCM ingest before the DOM snapshot prompt
          // refresh so early VAD speech_start events are never dropped.
          attachExternalAsr(options.asr);
          await options.asr.start();
          void refreshAsrContextPrompt(options.asr);
        }
        started = true;
      })();
    }
    try {
      await startWait;
    } catch (error) {
      startWait = null;
      throw emitError(error);
    }
    ensureOpen();
  };

  const syncActivity = (): void => {
    const speaking = ttsActive || ttsIsSpeaking(options.tts);
    ttsActive = speaking;
    controller.setActivity({
      actionActive: isTurnInFlight(browser),
      ttsActive: speaking,
    });
  };

  const cancelSpeech = async (): Promise<boolean> => {
    const hadCallback = typeof options.cancelSpeech === "function";
    const wasActive = ttsActive || ttsIsSpeaking(options.tts);
    ttsActive = false;
    controller.setActivity({ ttsActive: false });
    if (options.tts) {
      await options.tts.cancel();
    }
    if (hadCallback) {
      await options.cancelSpeech?.();
    }
    return wasActive || hadCallback;
  };

  const handleBargeIn = async (
    reason: StreamBargeInEvent["reason"],
    utteranceId: string | null,
  ): Promise<void> => {
    const abortTurn = isTurnInFlight(browser);
    const shouldCancelSpeech =
      ttsActive ||
      ttsIsSpeaking(options.tts) ||
      abortTurn ||
      typeof options.cancelSpeech === "function";
    const canceledSpeech = shouldCancelSpeech ? await cancelSpeech() : false;
    if (abortTurn) {
      turnGeneration += 1;
      await browser.abort(reason);
    }
    options.onBargeIn?.({
      reason,
      utteranceId,
      canceledSpeech,
      abortedTurn: abortTurn,
    });
    syncActivity();
  };

  const queueBargeIn = (reason: StreamBargeInEvent["reason"], utteranceId: string | null): void => {
    bargeInWait = bargeInWait.then(
      () => handleBargeIn(reason, utteranceId),
      () => handleBargeIn(reason, utteranceId),
    );
  };

  const warmSnapshot = async (): Promise<boolean> => {
    if (options.prefetchSnapshots === false) {
      return false;
    }
    try {
      const snapshot = await browser.adapter.captureSnapshot({ sessionId: browser.sessionId });
      if (options.asr && options.domAsrContext !== false) {
        applyAsrContextPrompt(options.asr, buildDomAsrContextPrompt(snapshot));
      }
      return true;
    } catch {
      return false;
    }
  };

  const toPartialEvent = async (input: {
    text: string;
    locale?: Locale;
    confidence?: number;
    utteranceId: string;
  }): Promise<StreamPartialEvent> => {
    sequence += 1;
    const snapshotWarmed = await warmSnapshot();
    const event: StreamPartialEvent = {
      text: input.text,
      normalized: normalizeTranscript(input.text),
      locale: input.locale ?? detectLanguage(input.text).locale,
      sequence,
      utteranceId: input.utteranceId,
      snapshotWarmed,
      ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
    };
    lastPartial = event;
    options.onPartial?.(event);
    return event;
  };

  const speakFeedback = (result: VoiceTurnResult): void => {
    const spoken = result.spoken;
    if (!spoken || spoken.length === 0 || !options.tts) {
      return;
    }
    ttsActive = true;
    controller.setActivity({ ttsActive: true, actionActive: false });
    void Promise.resolve(
      options.tts.speak(spoken, result.intent?.language.locale ? { locale: result.intent.language.locale } : {}),
    )
      .catch((error: unknown) => {
        emitError(error);
      })
      .finally(() => {
        if (!ttsIsSpeaking(options.tts)) {
          ttsActive = false;
          controller.setActivity({ ttsActive: false });
        }
      });
  };

  const markSpeechActive = (result: VoiceTurnResult): void => {
    if (result.spoken && result.spoken.length > 0) {
      ttsActive = true;
      controller.setActivity({ ttsActive: true, actionActive: false });
      speakFeedback(result);
      return;
    }
    controller.setActivity({ ttsActive: false, actionActive: false });
  };

  const executeFinal = async (input: VoiceInput, localeHint?: Locale): Promise<VoiceTurnResult> => {
    await bargeInWait;
    const generation = turnGeneration;
    const text = dedupeRestartedAsrTranscript(input.transcript.raw);
    options.onTurnStart?.({
      utteranceId: input.utteranceId,
      text,
      locale: localeHint ?? input.locale,
    });
    controller.setActivity({ actionActive: true, ttsActive: false });
    ttsActive = false;
    try {
      if (options.asr && options.domAsrContext !== false) {
        void refreshAsrContextPrompt(options.asr);
      }
      const result = await browser.speak(text, localeHint ? { localeHint } : {});
      if (generation !== turnGeneration) {
        return { ...result, superseded: true };
      }
      markSpeechActive(result);
      options.onTurnComplete?.(result);
      return { ...result, superseded: false };
    } catch (error) {
      throw emitError(error);
    } finally {
      if (generation === turnGeneration) {
        controller.setActivity({ actionActive: false });
      }
    }
  };

  controller.onBargeIn((event) => {
    queueBargeIn(event.reason, event.utteranceId);
  });

  controller.onVoiceInput((input) => {
    if (input.bargeIn.active) {
      return;
    }
    if (input.kind === "streaming") {
      latestStreaming = input;
      return;
    }
    const waiter = finalWaiters.shift();
    void executeFinal(input)
      .then((result) => waiter?.resolve(result))
      .catch((error: unknown) => waiter?.reject(error));
  });

  const session: VoiceStreamSession = {
    sessionId: browser.sessionId,
    async ready() {
      await ensureStarted();
    },
    async pushPartial(text, meta: StreamTranscriptMeta = {}) {
      await ensureStarted();
      const raw = text.trim();
      if (raw.length === 0) {
        throw new SdkError("INVALID_UTTERANCE", "Partial transcript text must not be empty.");
      }
      syncActivity();
      asr.emitPartial({
        transcript: raw,
        locale: meta.locale,
        confidence: meta.confidence,
        timestamp: meta.timestamp,
      });
      await bargeInWait;
      return toPartialEvent({
        text: raw,
        locale: meta.locale ?? latestStreaming?.locale,
        confidence: meta.confidence,
        utteranceId: latestStreaming?.utteranceId ?? `utt_partial_${sequence + 1}`,
      });
    },
    async pushFinal(text, meta: StreamTranscriptMeta = {}) {
      await ensureStarted();
      const raw = text.trim();
      if (raw.length === 0) {
        throw new SdkError("INVALID_UTTERANCE", "Utterance text must not be empty.");
      }
      syncActivity();
      const resultPromise = new Promise<VoiceTurnResult>((resolve, reject) => {
        finalWaiters.push({ resolve, reject });
      });
      asr.emitFinal({
        transcript: raw,
        locale: meta.locale,
        confidence: meta.confidence,
        timestamp: meta.timestamp,
      });
      try {
        return await resultPromise;
      } catch (error) {
        throw emitError(error);
      }
    },
    async interrupt(reason = "explicit_cancel") {
      ensureOpen();
      await ensureStarted();
      syncActivity();
      controller.cancel(reason === "timeout" ? "timeout" : "explicit_cancel");
      await bargeInWait;
    },
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      try {
        if (started && (isTurnInFlight(browser) || ttsActive || ttsIsSpeaking(options.tts))) {
          await handleBargeIn("explicit_cancel", null);
        } else if (options.tts && ttsIsSpeaking(options.tts)) {
          await options.tts.cancel();
        }
      } catch {
        // Closing still proceeds if abort or speech cancellation fails.
      }
      unsubscribeExternalEvent?.();
      unsubscribeExternalError?.();
      unsubscribeExternalEvent = null;
      unsubscribeExternalError = null;
      if (options.asr) {
        options.asr.setFallbackPolicy?.(null);
        try {
          await options.asr.stop();
        } catch {
          // Provider shutdown is best-effort during session close.
        }
      }
      for (const waiter of finalWaiters) {
        waiter.reject(new SdkError("CLOSED", "Voice stream session is closed."));
      }
      finalWaiters.length = 0;
      await controller.stop();
      await asr.close();
    },
    isClosed() {
      return closed || hooks.isBrowserClosed();
    },
    getPartial() {
      return lastPartial;
    },
  };

  if (options.asr || options.tts) {
    void ensureStarted().catch((error: unknown) => {
      emitError(error);
    });
  }

  return session;
}
