import { completeLanguageDetection, normalizeTranscript } from "./language.js";
import type { AsrEvent, AsrFallbackPolicy, AsrProvider } from "./providers.js";
import type {
  AsrAudioChunk,
  AsrTranscriptEvent,
  StreamingAsrProvider,
  StreamingAsrSession,
} from "./types.js";
import {
  DEFAULT_SILENCE_TIMEOUT_MS,
  DEFAULT_SPEECH_ENERGY_THRESHOLD,
  VoiceActivityDetector,
} from "./vad.js";

export const DEFAULT_WHISPER_BASE_URL = "http://127.0.0.1:8090";
export const DEFAULT_WHISPER_MODEL = "whisper-1";
export const DEFAULT_WHISPER_SAMPLE_RATE = 16_000;
export const DEFAULT_WHISPER_MAX_UTTERANCE_MS = 15_000;
export const DEFAULT_WHISPER_PARTIAL_INTERVAL_MS = 0;
/** Minimum silence gap before a resume is treated as a restarted utterance. */
export const WHISPER_RESTART_MIN_SILENCE_MS = 180;

const PCM_BYTES_PER_SAMPLE = 2;

type Listener<T> = (value: T) => void;

export type WhisperFetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: BodyInit;
    signal?: AbortSignal;
  },
) => Promise<WhisperFetchLikeResponse>;

export interface WhisperFetchLikeResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json?(): Promise<unknown>;
}

export interface WhisperHttpAsrProviderOptions {
  id?: string;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  language?: string;
  prompt?: string;
  sampleRate?: number;
  speechEnergyThreshold?: number;
  silenceEndpointMs?: number;
  maxUtteranceMs?: number;
  /** Rolling partial transcription interval in ms. 0 disables partials. */
  partialIntervalMs?: number;
  /**
   * When false, PCM is only transcribed on `finalize()` / `endUtterance()` /
   * max-utterance timeout. Useful for offline batch PCM feeds.
   */
  endpointOnSilence?: boolean;
  /** Minimum buffered audio duration (ms) required before a silence/final flush. */
  minUtteranceMs?: number;
  fetchImpl?: WhisperFetchLike;
}

/**
 * OpenAI-compatible HTTP Whisper ASR.
 *
 * Implements both {@link AsrProvider} (for `@talonlabs/sdk` `createStream({ asr })`)
 * and {@link StreamingAsrProvider} (for {@link VoiceTurnController}).
 *
 * Accepts 16 kHz 16-bit signed mono PCM chunks, runs local VAD endpointing,
 * encodes RIFF/WAV in pure TypeScript, and POSTs multipart/form-data to
 * `/v1/audio/transcriptions`.
 */
export class WhisperHttpAsrProvider implements AsrProvider, StreamingAsrProvider {
  readonly id: string;
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private language: string | undefined;
  private prompt: string | undefined;
  private fallbackPolicy: AsrFallbackPolicy | null = null;
  private readonly sampleRate: number;
  private readonly speechEnergyThreshold: number;
  private readonly silenceEndpointMs: number;
  private readonly maxUtteranceMs: number;
  private readonly partialIntervalMs: number;
  private readonly endpointOnSilence: boolean;
  private readonly minUtteranceMs: number;
  private readonly fetchImpl: WhisperFetchLike;

  private readonly asrEventListeners = new Set<Listener<AsrEvent>>();
  private readonly partialListeners = new Set<Listener<AsrTranscriptEvent>>();
  private readonly finalListeners = new Set<Listener<AsrTranscriptEvent>>();
  private readonly errorListeners = new Set<Listener<Error>>();

  private session: WhisperAsrSession | null = null;
  private started = false;
  private closed = false;
  private providerAbort: AbortController | null = null;

  constructor(options: WhisperHttpAsrProviderOptions = {}) {
    this.id = options.id ?? "whisper-http-asr";
    this.baseUrl = options.baseUrl ?? DEFAULT_WHISPER_BASE_URL;
    this.apiKey = options.apiKey;
    this.model = options.model ?? DEFAULT_WHISPER_MODEL;
    this.language = options.language;
    this.prompt = options.prompt;
    this.sampleRate = options.sampleRate ?? DEFAULT_WHISPER_SAMPLE_RATE;
    this.speechEnergyThreshold =
      options.speechEnergyThreshold ?? DEFAULT_SPEECH_ENERGY_THRESHOLD;
    this.silenceEndpointMs = options.silenceEndpointMs ?? DEFAULT_SILENCE_TIMEOUT_MS;
    this.maxUtteranceMs = options.maxUtteranceMs ?? DEFAULT_WHISPER_MAX_UTTERANCE_MS;
    this.partialIntervalMs =
      options.partialIntervalMs ?? DEFAULT_WHISPER_PARTIAL_INTERVAL_MS;
    this.endpointOnSilence = options.endpointOnSilence ?? true;
    this.minUtteranceMs = options.minUtteranceMs ?? 200;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
  }

  // --- AsrProvider ---------------------------------------------------------

  async start(): Promise<void> {
    this.assertOpen();
    if (this.started) {
      return;
    }
    this.providerAbort = new AbortController();
    this.session = new WhisperAsrSession(`asr_${this.id}`, this, this.providerAbort.signal);
    this.started = true;
  }

  async stop(): Promise<void> {
    this.started = false;
    const session = this.session;
    this.session = null;
    const abort = this.providerAbort;
    this.providerAbort = null;
    if (abort && !abort.signal.aborted) {
      abort.abort();
    }
    if (session) {
      await session.close();
    }
  }

  sendAudio(chunk: Uint8Array | ArrayBuffer): void {
    if (!this.started || this.closed || !this.session || this.session.closed) {
      return;
    }
    const data = chunk instanceof ArrayBuffer ? new Uint8Array(chunk) : chunk;
    this.session.pushAudio({
      data,
      timestampMs: Date.now(),
      energy: pcmFrameEnergy(data),
    });
  }

  finalize(): void {
    if (!this.session || this.session.closed) {
      return;
    }
    void this.session.flush("finalize");
  }

  keepAlive(): void {
    // HTTP Whisper has no keep-alive control frame.
  }

  setFallbackPolicy(policy: AsrFallbackPolicy | null): void {
    this.fallbackPolicy = policy;
  }

  setContextPrompt(prompt: string): void {
    this.prompt = prompt;
  }

  updateContext(ctx: { prompt?: string; language?: string | null }): void {
    if (ctx.prompt !== undefined) {
      this.prompt = ctx.prompt;
    }
    if (ctx.language !== undefined) {
      this.language = ctx.language === null || ctx.language.length === 0 ? undefined : ctx.language;
    }
  }

  onEvent(listener: Listener<AsrEvent>): () => void {
    this.asrEventListeners.add(listener);
    return () => {
      this.asrEventListeners.delete(listener);
    };
  }

  // --- StreamingAsrProvider ------------------------------------------------

  async startSession(options: {
    sessionId: string;
    signal?: AbortSignal;
  }): Promise<StreamingAsrSession> {
    this.assertOpen();
    if (this.session && !this.session.closed) {
      await this.session.close();
    }
    const abort = new AbortController();
    this.providerAbort = abort;
    if (options.signal) {
      if (options.signal.aborted) {
        abort.abort();
      } else {
        options.signal.addEventListener(
          "abort",
          () => {
            abort.abort();
            void this.session?.close();
          },
          { once: true },
        );
      }
    }
    this.session = new WhisperAsrSession(options.sessionId, this, abort.signal);
    this.started = true;
    return this.session;
  }

  onPartial(listener: Listener<AsrTranscriptEvent>): () => void {
    this.partialListeners.add(listener);
    return () => {
      this.partialListeners.delete(listener);
    };
  }

  onFinal(listener: Listener<AsrTranscriptEvent>): () => void {
    this.finalListeners.add(listener);
    return () => {
      this.finalListeners.delete(listener);
    };
  }

  onError(listener: Listener<Error>): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.started = false;
    const abort = this.providerAbort;
    this.providerAbort = null;
    if (abort && !abort.signal.aborted) {
      abort.abort();
    }
    if (this.session && !this.session.closed) {
      await this.session.close();
    }
    this.session = null;
    this.asrEventListeners.clear();
    this.partialListeners.clear();
    this.finalListeners.clear();
    this.errorListeners.clear();
  }

  /** Encode PCM s16le mono into a RIFF/WAV buffer (exported for tests). */
  encodeWav(pcm: Uint8Array): Uint8Array {
    return encodePcm16MonoWav(pcm, this.sampleRate);
  }

  /** Build the OpenAI-compatible transcriptions URL (exported for tests). */
  transcriptionsUrl(): string {
    return buildTranscriptionsUrl(this.baseUrl);
  }

  /** @internal */ get _config() {
    return {
      baseUrl: this.baseUrl,
      sampleRate: this.sampleRate,
      speechEnergyThreshold: this.speechEnergyThreshold,
      silenceEndpointMs: this.silenceEndpointMs,
      maxUtteranceMs: this.maxUtteranceMs,
      partialIntervalMs: this.partialIntervalMs,
      endpointOnSilence: this.endpointOnSilence,
      minUtteranceMs: this.minUtteranceMs,
      model: this.model,
      language: this.language,
      prompt: this.prompt,
      fallbackPolicy: this.fallbackPolicy,
      apiKey: this.apiKey,
      fetchImpl: this.fetchImpl,
    };
  }

  /** @internal */ emitSpeechStart(energy?: number): void {
    const timestamp = new Date().toISOString();
    const asrEvent: AsrEvent = {
      type: "speech_start",
      transcript: "",
      normalized: "",
      locale: "en",
      detectedLanguages: ["en"],
      codeSwitching: false,
      timestamp,
      isFinal: false,
      speechFinal: false,
      utteranceEnd: false,
      ...(energy !== undefined ? { energy } : {}),
    };
    for (const listener of this.asrEventListeners) {
      listener(asrEvent);
    }
  }

  /** @internal */ emitTranscript(
    kind: "partial" | "final",
    transcript: string,
    confidence?: number,
  ): void {
    const trimmed = transcript.trim();
    if (trimmed.length === 0) {
      return;
    }
    const language = completeLanguageDetection(trimmed);
    const timestamp = new Date().toISOString();
    const normalized = normalizeTranscript(trimmed);
    const streamingEvent: AsrTranscriptEvent = {
      transcript: trimmed,
      normalized,
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      timestamp,
      ...(confidence !== undefined ? { confidence } : {}),
    };
    const asrEvent: AsrEvent = {
      type: kind,
      transcript: trimmed,
      normalized,
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      timestamp,
      isFinal: kind === "final",
      speechFinal: kind === "final",
      utteranceEnd: kind === "final",
      ...(confidence !== undefined ? { confidence } : {}),
    };

    if (kind === "partial") {
      for (const listener of this.partialListeners) {
        listener(streamingEvent);
      }
    } else {
      for (const listener of this.finalListeners) {
        listener(streamingEvent);
      }
    }
    for (const listener of this.asrEventListeners) {
      listener(asrEvent);
    }
  }

  /** @internal */ emitError(error: Error): void {
    for (const listener of this.errorListeners) {
      try {
        listener(error);
      } catch {
        // Listener failures must not become unhandled rejections.
      }
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("WhisperHttpAsrProvider is closed");
    }
  }
}

class WhisperAsrSession implements StreamingAsrSession {
  readonly sessionId: string;
  closed = false;

  private readonly provider: WhisperHttpAsrProvider;
  private readonly signal: AbortSignal;
  private readonly vad: VoiceActivityDetector;
  private readonly pcmChunks: Uint8Array[] = [];
  private pcmByteLength = 0;
  private speaking = false;
  private silenceAccumMs = 0;
  private utteranceStartedAtMs: number | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private partialTimer: ReturnType<typeof setInterval> | null = null;
  private flushInFlight: Promise<void> | null = null;
  private generation = 0;

  constructor(sessionId: string, provider: WhisperHttpAsrProvider, signal: AbortSignal) {
    this.sessionId = sessionId;
    this.provider = provider;
    this.signal = signal;
    this.vad = new VoiceActivityDetector({
      speechEnergyThreshold: provider._config.speechEnergyThreshold,
      silenceTimeoutMs: provider._config.silenceEndpointMs,
    });
    if (signal.aborted) {
      this.closed = true;
    } else {
      signal.addEventListener(
        "abort",
        () => {
          void this.close();
        },
        { once: true },
      );
    }
  }

  pushAudio(chunk: AsrAudioChunk): void {
    if (this.closed || this.signal.aborted) {
      return;
    }
    if (typeof chunk.data === "string") {
      return;
    }
    const pcm = chunk.data;
    if (pcm.byteLength === 0) {
      return;
    }

    const energy = chunk.energy ?? pcmFrameEnergy(pcm);
    const transition = this.vad.push(energy);
    const now = chunk.timestampMs;

    const frameMs =
      (pcm.byteLength / PCM_BYTES_PER_SAMPLE / this.provider._config.sampleRate) * 1000;

    if (transition === "speech_start" || transition === "speech_continue") {
      this.clearSilenceTimer();
      if (transition === "speech_start") {
        // Only replace the buffer / re-emit onset after a sustained silence gap
        // (partial clip then full restart). Brief energy dips mid-word must not
        // truncate PCM or spam barge-in speech_start events.
        const sustainedRestart =
          this.speaking &&
          this.silenceAccumMs >= WHISPER_RESTART_MIN_SILENCE_MS &&
          this.pcmByteLength > 0;
        if (sustainedRestart) {
          this.pcmChunks.length = 0;
          this.pcmByteLength = 0;
          this.generation += 1;
          this.stopPartialTimer();
          this.utteranceStartedAtMs = now;
          this.startPartialTimer();
        }
        const emitOnset = !this.speaking || sustainedRestart;
        this.silenceAccumMs = 0;
        if (emitOnset) {
          this.provider.emitSpeechStart(energy);
        }
      }
      if (!this.speaking) {
        this.speaking = true;
        this.utteranceStartedAtMs = now;
        this.startPartialTimer();
      }
      this.silenceAccumMs = 0;
      this.appendPcm(pcm);
      if (
        this.utteranceStartedAtMs !== null &&
        now - this.utteranceStartedAtMs >= this.provider._config.maxUtteranceMs
      ) {
        void this.flush("max_utterance");
      }
      return;
    }

    if (this.speaking) {
      this.silenceAccumMs += frameMs;
      this.appendPcm(pcm);
      if (this.provider._config.endpointOnSilence) {
        this.scheduleSilenceFlush();
      }
    }
  }

  endUtterance(): void {
    void this.flush("end_utterance");
  }

  async flush(_reason: string = "flush"): Promise<void> {
    if (this.closed || this.signal.aborted) {
      return;
    }
    this.clearSilenceTimer();
    this.stopPartialTimer();

    if (this.flushInFlight) {
      await this.flushInFlight;
      return;
    }

    const pcm = this.takeBufferedPcm();
    this.speaking = false;
    this.silenceAccumMs = 0;
    this.utteranceStartedAtMs = null;
    this.vad.markTurnEnded();

    if (!pcm || pcm.byteLength === 0 || isNearSilentPcm(pcm)) {
      return;
    }
    const durationMs =
      (pcm.byteLength / PCM_BYTES_PER_SAMPLE / this.provider._config.sampleRate) * 1000;
    if (durationMs < this.provider._config.minUtteranceMs) {
      return;
    }

    const generation = ++this.generation;
    this.flushInFlight = this.transcribe(pcm, "final", generation).finally(() => {
      this.flushInFlight = null;
    });
    await this.flushInFlight;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.clearSilenceTimer();
    this.stopPartialTimer();
    this.pcmChunks.length = 0;
    this.pcmByteLength = 0;
    this.speaking = false;
    this.silenceAccumMs = 0;
    this.generation += 1;
  }

  private appendPcm(pcm: Uint8Array): void {
    this.pcmChunks.push(pcm.slice());
    this.pcmByteLength += pcm.byteLength;
  }

  private takeBufferedPcm(): Uint8Array | null {
    if (this.pcmByteLength === 0) {
      return null;
    }
    const out = new Uint8Array(this.pcmByteLength);
    let offset = 0;
    for (const chunk of this.pcmChunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.pcmChunks.length = 0;
    this.pcmByteLength = 0;
    return out;
  }

  private peekBufferedPcm(): Uint8Array | null {
    if (this.pcmByteLength === 0) {
      return null;
    }
    const out = new Uint8Array(this.pcmByteLength);
    let offset = 0;
    for (const chunk of this.pcmChunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  private scheduleSilenceFlush(): void {
    this.clearSilenceTimer();
    this.silenceTimer = setTimeout(() => {
      this.silenceTimer = null;
      void this.flush("silence");
    }, this.provider._config.silenceEndpointMs);
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  private startPartialTimer(): void {
    const interval = this.provider._config.partialIntervalMs;
    if (interval <= 0 || this.partialTimer !== null) {
      return;
    }
    this.partialTimer = setInterval(() => {
      if (this.closed || this.signal.aborted || !this.speaking) {
        return;
      }
      const pcm = this.peekBufferedPcm();
      if (!pcm || pcm.byteLength === 0 || isNearSilentPcm(pcm)) {
        return;
      }
      const generation = this.generation;
      void this.transcribe(pcm, "partial", generation);
    }, interval);
  }

  private stopPartialTimer(): void {
    if (this.partialTimer !== null) {
      clearInterval(this.partialTimer);
      this.partialTimer = null;
    }
  }

  private async transcribe(
    pcm: Uint8Array,
    kind: "partial" | "final",
    generation: number,
  ): Promise<void> {
    if (this.closed || this.signal.aborted || generation !== this.generation) {
      return;
    }

    const wav = encodePcm16MonoWav(pcm, this.provider._config.sampleRate);
    const transcriptionUrl = this.provider.transcriptionsUrl();

    const form = new FormData();
    const wavCopy = Uint8Array.from(wav);
    const blob = new Blob([wavCopy.buffer], { type: "audio/wav" });
    form.append("file", blob, "utterance.wav");
    form.append("model", this.provider._config.model);
    form.append("response_format", "json");
    if (this.provider._config.language) {
      form.append("language", this.provider._config.language);
    }
    if (this.provider._config.prompt) {
      form.append("prompt", this.provider._config.prompt);
    }

    const headers: Record<string, string> = {};
    if (this.provider._config.apiKey) {
      headers.Authorization = `Bearer ${this.provider._config.apiKey}`;
    }

    const abort = new AbortController();
    const onAbort = () => abort.abort();
    this.signal.addEventListener("abort", onAbort, { once: true });

    try {
      const response = await this.provider._config.fetchImpl(transcriptionUrl, {
        method: "POST",
        headers,
        body: form,
        signal: abort.signal,
      });

      if (this.closed || this.signal.aborted || generation !== this.generation) {
        return;
      }

      if (!response.ok) {
        const detail = await safeResponseText(response);
        throw new Error(
          `Whisper transcription failed with status ${response.status}${detail ? `: ${detail}` : "."}`,
        );
      }

      let payload = await parseTranscriptionResponse(response);
      if (this.closed || this.signal.aborted || generation !== this.generation) {
        return;
      }
      const policy = this.provider._config.fallbackPolicy;
      if (kind === "final" && policy) {
        const fallbackLanguage = policy.languageFor(
          payload.text.trim(),
          this.provider._config.language,
        );
        if (fallbackLanguage) {
          try {
            const retryForm = new FormData();
            retryForm.append("file", blob, "utterance.wav");
            retryForm.append("model", this.provider._config.model);
            retryForm.append("response_format", "json");
            if (this.provider._config.prompt) {
              retryForm.append("prompt", this.provider._config.prompt);
            }
            if (fallbackLanguage !== "auto") {
              retryForm.set("language", fallbackLanguage);
            }
            const fallbackPrompt = policy.promptFor?.(this.provider._config.prompt, fallbackLanguage);
            if (fallbackPrompt) {
              retryForm.set("prompt", fallbackPrompt);
            }
            const retry = await this.provider._config.fetchImpl(transcriptionUrl, {
              method: "POST",
              headers,
              body: retryForm,
              signal: abort.signal,
            });
            if (this.closed || this.signal.aborted || generation !== this.generation) {
              return;
            }
            if (retry.ok) {
              const alternative = await parseTranscriptionResponse(retry);
              if (
                alternative.text.trim() &&
                policy.accept(payload.text.trim(), alternative.text.trim())
              ) {
                payload = alternative;
              }
            }
          } catch {
            // The original transcript remains usable if the optional retry fails.
          }
          if (this.closed || this.signal.aborted || generation !== this.generation) {
            return;
          }
        }
      }
      this.provider.emitTranscript(kind, payload.text, payload.confidence);
    } catch (error) {
      if (
        this.closed ||
        this.signal.aborted ||
        generation !== this.generation ||
        isAbortError(error)
      ) {
        return;
      }
      this.provider.emitError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.signal.removeEventListener("abort", onAbort);
    }
  }
}

export function buildTranscriptionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (trimmed.endsWith("/v1/audio/transcriptions")) {
    return trimmed;
  }
  if (trimmed.endsWith("/v1")) {
    return `${trimmed}/audio/transcriptions`;
  }
  return `${trimmed}/v1/audio/transcriptions`;
}

/**
 * Encode 16-bit signed little-endian mono PCM into a RIFF/WAV container.
 */
export function encodePcm16MonoWav(pcm: Uint8Array, sampleRate: number): Uint8Array {
  const dataSize = pcm.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const out = new Uint8Array(buffer);

  writeAscii(out, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(out, 8, "WAVE");
  writeAscii(out, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // audio format = PCM
  view.setUint16(22, 1, true); // channels = mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * PCM_BYTES_PER_SAMPLE, true); // byte rate
  view.setUint16(32, PCM_BYTES_PER_SAMPLE, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(out, 36, "data");
  view.setUint32(40, dataSize, true);
  out.set(pcm, 44);
  return out;
}

/** RMS energy of a PCM s16le frame, normalized to approximately [0, 1]. */
export function pcmFrameEnergy(pcm: Uint8Array): number {
  if (pcm.byteLength < PCM_BYTES_PER_SAMPLE) {
    return 0;
  }
  const sampleCount = Math.floor(pcm.byteLength / PCM_BYTES_PER_SAMPLE);
  const view = new DataView(pcm.buffer, pcm.byteOffset, sampleCount * PCM_BYTES_PER_SAMPLE);
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = view.getInt16(i * PCM_BYTES_PER_SAMPLE, true) / 32768;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / sampleCount);
  // Scale so typical speech (~0.05-0.3 RMS) clears the default 0.5 threshold
  // when amplified; callers may pass a lower speechEnergyThreshold for quiet TTS.
  return Math.min(1, rms * 4);
}

export function isNearSilentPcm(pcm: Uint8Array, threshold = 0.01): boolean {
  return pcmFrameEnergy(pcm) < threshold;
}

function writeAscii(target: Uint8Array, offset: number, value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    target[offset + i] = value.charCodeAt(i);
  }
}

async function parseTranscriptionResponse(
  response: WhisperFetchLikeResponse,
): Promise<{ text: string; confidence?: number }> {
  const raw = await response.text();
  try {
    const parsed = JSON.parse(raw) as { text?: unknown; confidence?: unknown };
    const text = typeof parsed.text === "string" ? parsed.text : "";
    return {
      text,
      ...(typeof parsed.confidence === "number" ? { confidence: parsed.confidence } : {}),
    };
  } catch {
    return { text: raw.trim() };
  }
}

async function safeResponseText(response: WhisperFetchLikeResponse): Promise<string> {
  try {
    const text = await response.text();
    return text.slice(0, 240);
  } catch {
    return "";
  }
}

async function defaultFetch(
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: BodyInit;
    signal?: AbortSignal;
  },
): Promise<WhisperFetchLikeResponse> {
  if (typeof globalThis.fetch !== "function") {
    throw new Error("A fetch implementation is required for WhisperHttpAsrProvider.");
  }
  return globalThis.fetch(input, init);
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && error.name === "AbortError") ||
    (typeof error === "object" &&
      error !== null &&
      "name" in error &&
      (error as { name?: unknown }).name === "AbortError")
  );
}
