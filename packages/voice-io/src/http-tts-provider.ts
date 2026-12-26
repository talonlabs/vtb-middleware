import type { TtsAudioMeta, TtsProvider, TtsSpeakMeta } from "./providers.js";

export const DEFAULT_TTS_BASE_URL = "https://api.openai.com";
export const DEFAULT_TTS_MODEL = "tts-1";
export const DEFAULT_TTS_VOICE = "alloy";
export const DEFAULT_TTS_FORMAT = "mp3";
export const DEFAULT_TTS_SPEED = 1;

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<FetchLikeResponse>;

export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
  text?(): Promise<string>;
}

export interface HttpTtsProviderOptions {
  id?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  voice?: string;
  format?: string;
  speed?: number;
  fetchImpl?: FetchLike;
  onAudio?: (audio: ArrayBuffer, meta: TtsAudioMeta) => void | Promise<void>;
  onCancel?: () => void | Promise<void>;
  onError?: (error: Error) => void;
}

export class HttpTtsProvider implements TtsProvider {
  readonly id: string;
  private readonly apiKey: string | undefined;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly voice: string;
  private readonly format: string;
  private readonly speed: number;
  private readonly fetchImpl: FetchLike;
  private readonly onAudio: HttpTtsProviderOptions["onAudio"];
  private readonly onCancel: HttpTtsProviderOptions["onCancel"];
  private readonly onError: HttpTtsProviderOptions["onError"];

  private speakingState = false;
  private abortController: AbortController | null = null;
  private generation = 0;

  constructor(options: HttpTtsProviderOptions = {}) {
    this.id = options.id ?? "http-tts";
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? DEFAULT_TTS_BASE_URL;
    this.model = options.model ?? DEFAULT_TTS_MODEL;
    this.voice = options.voice ?? DEFAULT_TTS_VOICE;
    this.format = options.format ?? DEFAULT_TTS_FORMAT;
    this.speed = options.speed ?? DEFAULT_TTS_SPEED;
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.onAudio = options.onAudio;
    this.onCancel = options.onCancel;
    this.onError = options.onError;
  }

  get speaking(): boolean {
    return this.speakingState;
  }

  isSpeaking(): boolean {
    return this.speakingState;
  }

  async speak(text: string, meta: TtsSpeakMeta = {}): Promise<void> {
    const spoken = text.trim();
    if (spoken.length === 0) {
      return;
    }
    if (this.speakingState) {
      await this.cancel();
    }

    const generation = ++this.generation;
    const controller = new AbortController();
    this.abortController = controller;
    this.speakingState = true;

    const voice = meta.voice ?? this.voice;
    const format = meta.format ?? this.format;
    const url = buildSpeechUrl(this.baseUrl);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    try {
      const response = await this.fetchImpl(url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: this.model,
          input: spoken,
          voice,
          response_format: format,
          speed: this.speed,
        }),
        signal: controller.signal,
      });

      if (generation !== this.generation || controller.signal.aborted) {
        return;
      }

      if (!response.ok) {
        throw new Error(`TTS request failed with status ${response.status}.`);
      }

      const audio = await response.arrayBuffer();
      if (generation !== this.generation || controller.signal.aborted) {
        return;
      }

      const audioMeta: TtsAudioMeta = {
        text: spoken,
        model: this.model,
        voice,
        format,
        contentType: response.headers.get("content-type"),
        ...(meta.locale ? { locale: meta.locale } : {}),
      };
      await this.onAudio?.(audio, audioMeta);
    } catch (error) {
      if (generation !== this.generation || controller.signal.aborted || isAbortError(error)) {
        return;
      }
      const wrapped = error instanceof Error ? error : new Error(String(error));
      this.onError?.(wrapped);
      throw wrapped;
    } finally {
      if (generation === this.generation) {
        this.speakingState = false;
        this.abortController = null;
      }
    }
  }

  async cancel(): Promise<void> {
    const wasSpeaking = this.speakingState || this.abortController !== null;
    this.generation += 1;
    this.speakingState = false;
    const controller = this.abortController;
    this.abortController = null;
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }
    if (wasSpeaking) {
      await this.onCancel?.();
    }
  }
}

export function buildSpeechUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, "");
  if (trimmed.endsWith("/v1/audio/speech")) {
    return trimmed;
  }
  if (trimmed.endsWith("/v1")) {
    return `${trimmed}/audio/speech`;
  }
  return `${trimmed}/v1/audio/speech`;
}

async function defaultFetch(
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): Promise<FetchLikeResponse> {
  if (typeof globalThis.fetch !== "function") {
    throw new Error("A fetch implementation is required for HttpTtsProvider.");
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
