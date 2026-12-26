import {
  SCHEMA_VERSION,
  parseVoiceInput,
  type Locale,
  type VoiceInput,
} from "@talonlabs/protocol";
import { completeLanguageDetection, normalizeTranscript } from "./language.js";
import type {
  AsrAudioChunk,
  AsrTranscriptEvent,
  BargeInEvent,
  BargeInReason,
  StreamingAsrProvider,
  StreamingAsrSession,
  VadFrame,
  VoiceTurnActivity,
} from "./types.js";
import {
  DEFAULT_SILENCE_TIMEOUT_MS,
  DEFAULT_SPEECH_ENERGY_THRESHOLD,
  VoiceActivityDetector,
} from "./vad.js";

export const BARGE_IN_BUDGET_MS = 150;
export { DEFAULT_SILENCE_TIMEOUT_MS };

type VoiceInputListener = (input: VoiceInput) => void;
type BargeInListener = (event: BargeInEvent) => void;

export interface VoiceTurnControllerOptions {
  sessionId: string;
  asr: StreamingAsrProvider;
  silenceTimeoutMs?: number;
  bargeInBudgetMs?: number;
  speechEnergyThreshold?: number;
  createUtteranceId?: () => string;
}

export class VoiceTurnController {
  private readonly sessionId: string;
  private readonly asr: StreamingAsrProvider;
  private readonly silenceTimeoutMs: number;
  private readonly bargeInBudgetMs: number;
  private readonly vad: VoiceActivityDetector;
  private readonly createUtteranceId: () => string;
  private readonly voiceInputListeners = new Set<VoiceInputListener>();
  private readonly bargeInListeners = new Set<BargeInListener>();

  private session: StreamingAsrSession | null = null;
  private unsubscribePartial: (() => void) | null = null;
  private unsubscribeFinal: (() => void) | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private sequence = 0;
  private utteranceSeq = 0;
  private utteranceId = "";
  private latestRaw = "";
  private latestNormalized = "";
  private latestLocale: Locale = "en";
  private latestLanguages: Array<"en" | "zh"> = ["en"];
  private latestCodeSwitching = false;
  private turnOpen = false;
  private finalized = false;
  private actionActive = false;
  private ttsActive = false;
  private abortController: AbortController | null = null;
  private started = false;

  constructor(options: VoiceTurnControllerOptions) {
    this.sessionId = options.sessionId;
    this.asr = options.asr;
    this.silenceTimeoutMs = options.silenceTimeoutMs ?? DEFAULT_SILENCE_TIMEOUT_MS;
    this.bargeInBudgetMs = options.bargeInBudgetMs ?? BARGE_IN_BUDGET_MS;
    this.vad = new VoiceActivityDetector({
      speechEnergyThreshold: options.speechEnergyThreshold ?? DEFAULT_SPEECH_ENERGY_THRESHOLD,
      silenceTimeoutMs: this.silenceTimeoutMs,
    });
    this.createUtteranceId =
      options.createUtteranceId ??
      (() => {
        this.utteranceSeq += 1;
        return `utt_${this.utteranceSeq}`;
      });
  }

  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.session = await this.asr.startSession({ sessionId: this.sessionId });
    this.unsubscribePartial = this.asr.onPartial((event) => {
      this.handleTranscript(event, "streaming");
    });
    this.unsubscribeFinal = this.asr.onFinal((event) => {
      this.handleTranscript(event, "final");
    });
    this.started = true;
  }

  async stop(): Promise<void> {
    this.clearSilenceTimer();
    this.unsubscribePartial?.();
    this.unsubscribeFinal?.();
    this.unsubscribePartial = null;
    this.unsubscribeFinal = null;
    if (this.session) {
      await this.session.close();
      this.session = null;
    }
    this.started = false;
    this.vad.reset();
  }

  onVoiceInput(listener: VoiceInputListener): () => void {
    this.voiceInputListeners.add(listener);
    return () => {
      this.voiceInputListeners.delete(listener);
    };
  }

  onBargeIn(listener: BargeInListener): () => void {
    this.bargeInListeners.add(listener);
    return () => {
      this.bargeInListeners.delete(listener);
    };
  }

  setActivity(activity: VoiceTurnActivity): void {
    if (activity.actionActive !== undefined) {
      this.actionActive = activity.actionActive;
    }
    if (activity.ttsActive !== undefined) {
      this.ttsActive = activity.ttsActive;
    }
  }

  beginAction(): AbortController {
    this.abortController = new AbortController();
    this.actionActive = true;
    return this.abortController;
  }

  getActiveAbortSignal(): AbortSignal | null {
    return this.abortController?.signal ?? null;
  }

  cancel(reason: Exclude<BargeInReason, "user_speech"> = "explicit_cancel"): void {
    this.triggerBargeIn(reason, Date.now());
  }

  pushVadFrame(frame: VadFrame): void {
    const transition = this.vad.push(frame.energy);
    if (transition === "speech_start" || transition === "speech_continue") {
      this.clearSilenceTimer();
      if (transition === "speech_start") {
        this.onSpeechStart(frame.timestampMs);
      }
      return;
    }

    if (transition === "silence_start" && this.turnOpen && !this.finalized) {
      this.scheduleSilenceFinalization();
    }
  }

  pushAudio(chunk: AsrAudioChunk): void {
    this.session?.pushAudio(chunk);
    if (chunk.energy !== undefined) {
      this.pushVadFrame({ energy: chunk.energy, timestampMs: chunk.timestampMs });
    }
  }

  private onSpeechStart(timestampMs: number): void {
    if (this.isInterruptible()) {
      this.triggerBargeIn("user_speech", timestampMs);
    }
    if (!this.turnOpen || this.finalized) {
      this.openTurn();
    }
  }

  private handleTranscript(event: AsrTranscriptEvent, kind: "streaming" | "final"): void {
    if (this.isInterruptible()) {
      this.triggerBargeIn("user_speech", Date.now());
    }
    if (!this.turnOpen || this.finalized) {
      this.openTurn();
    }

    this.latestRaw = event.transcript;
    this.latestNormalized = event.normalized || normalizeTranscript(event.transcript);
    this.latestLocale = event.locale;
    this.latestLanguages = event.detectedLanguages;
    this.latestCodeSwitching = event.codeSwitching;

    if (kind === "streaming") {
      this.emitVoiceInput("streaming", false);
      return;
    }

    this.finalizeTurn();
  }

  private openTurn(): void {
    this.utteranceId = this.createUtteranceId();
    this.turnOpen = true;
    this.finalized = false;
    this.latestRaw = "";
    this.latestNormalized = "";
    this.latestLocale = "en";
    this.latestLanguages = ["en"];
    this.latestCodeSwitching = false;
  }

  private scheduleSilenceFinalization(): void {
    this.clearSilenceTimer();
    this.silenceTimer = setTimeout(() => {
      this.silenceTimer = null;
      if (this.turnOpen && !this.finalized && this.latestRaw.length > 0) {
        this.finalizeTurn();
      }
    }, this.silenceTimeoutMs);
  }

  private finalizeTurn(): void {
    if (!this.turnOpen || this.finalized) {
      return;
    }
    this.clearSilenceTimer();
    this.emitVoiceInput("final", false);
    this.finalized = true;
    this.turnOpen = false;
    this.vad.markTurnEnded();
  }

  private triggerBargeIn(reason: BargeInReason, detectedAtMs: number): void {
    if (!this.isInterruptible() && reason === "user_speech") {
      return;
    }

    const abortedAtMs = Date.now();
    const latencyMs = Math.max(0, abortedAtMs - detectedAtMs);
    if (this.abortController && !this.abortController.signal.aborted) {
      this.abortController.abort();
    }
    this.actionActive = false;
    this.ttsActive = false;

    const event: BargeInEvent = {
      sessionId: this.sessionId,
      utteranceId: this.utteranceId || this.createUtteranceId(),
      reason,
      abortedAtMs,
      latencyMs,
      withinBudget: latencyMs <= this.bargeInBudgetMs,
    };
    for (const listener of this.bargeInListeners) {
      listener(event);
    }

    if (!this.turnOpen || this.finalized) {
      this.openTurn();
    }
    this.emitVoiceInput("streaming", true, reason);
  }

  private emitVoiceInput(
    kind: "streaming" | "final",
    bargeInActive: boolean,
    reason?: BargeInReason,
  ): void {
    this.sequence += 1;
    const language = completeLanguageDetection(this.latestRaw, {
      locale: this.latestLocale,
      detectedLanguages: this.latestLanguages,
      codeSwitching: this.latestCodeSwitching,
    });
    const payload: VoiceInput = {
      schemaVersion: SCHEMA_VERSION,
      sessionId: this.sessionId,
      utteranceId: this.utteranceId,
      sequence: this.sequence,
      kind,
      transcript: {
        raw: this.latestRaw,
        normalized: this.latestNormalized,
      },
      locale: language.locale,
      language: {
        locale: language.locale,
        detectedLanguages: language.detectedLanguages,
        codeSwitching: language.codeSwitching,
        rawText: this.latestRaw,
        normalizedText: this.latestNormalized,
      },
      bargeIn: bargeInActive ? { active: true, reason: reason ?? "user_speech" } : { active: false },
      timestamp: new Date().toISOString(),
    };

    const parsed = parseVoiceInput(payload);
    for (const listener of this.voiceInputListeners) {
      listener(parsed);
    }
  }

  private isInterruptible(): boolean {
    return this.actionActive || this.ttsActive;
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }
}
