import { completeLanguageDetection, normalizeTranscript } from "./language.js";
import type { AsrEvent, AsrProvider } from "./providers.js";

export const DEFAULT_DEEPGRAM_LISTEN_URL = "wss://api.deepgram.com/v1/listen";
export const DEFAULT_DEEPGRAM_MODEL = "nova-2";
export const DEFAULT_DEEPGRAM_LANGUAGE = "multi";
export const DEFAULT_DEEPGRAM_ENCODING = "linear16";
export const DEFAULT_DEEPGRAM_SAMPLE_RATE = 16_000;
export const DEFAULT_DEEPGRAM_ENDPOINTING_MS = 300;
export const DEFAULT_DEEPGRAM_UTTERANCE_END_MS = 1_000;

const SOCKET_OPEN = 1;

export type DeepgramLanguage = "multi" | "en" | "zh" | (string & {});

export interface DeepgramWebSocketLike {
  readonly readyState: number;
  send(data: string | ArrayBufferLike | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: DeepgramSocketEvent) => void,
  ): void;
  removeEventListener?(
    type: "open" | "message" | "error" | "close",
    listener: (event: DeepgramSocketEvent) => void,
  ): void;
}

export interface DeepgramSocketEvent {
  data?: unknown;
  message?: string;
  code?: number;
  reason?: string;
  error?: unknown;
}

export type DeepgramWebSocketFactory = (
  url: string,
  protocols?: string[],
) => DeepgramWebSocketLike;

export interface DeepgramAsrProviderOptions {
  id?: string;
  apiKey?: string;
  url?: string;
  model?: string;
  language?: DeepgramLanguage;
  encoding?: string;
  sampleRate?: number;
  interimResults?: boolean;
  endpointing?: number | boolean;
  utteranceEndMs?: number;
  webSocketFactory?: DeepgramWebSocketFactory;
}

type Listener<T> = (value: T) => void;

export class DeepgramAsrProvider implements AsrProvider {
  readonly id: string;
  private readonly apiKey: string | undefined;
  private readonly url: string;
  private readonly model: string;
  private readonly language: string;
  private readonly encoding: string;
  private readonly sampleRate: number;
  private readonly interimResults: boolean;
  private readonly endpointing: number | boolean;
  private readonly utteranceEndMs: number;
  private readonly webSocketFactory: DeepgramWebSocketFactory;
  private readonly eventListeners = new Set<Listener<AsrEvent>>();
  private readonly errorListeners = new Set<Listener<Error>>();

  private socket: DeepgramWebSocketLike | null = null;
  private startWait: Promise<void> | null = null;
  private started = false;
  private stopped = false;
  private committed = "";
  private unstable = "";
  private latestTranscript = "";
  private utteranceFinalized = false;

  constructor(options: DeepgramAsrProviderOptions = {}) {
    this.id = options.id ?? "deepgram-asr";
    this.apiKey = options.apiKey;
    this.url = options.url ?? DEFAULT_DEEPGRAM_LISTEN_URL;
    this.model = options.model ?? DEFAULT_DEEPGRAM_MODEL;
    this.language = options.language ?? DEFAULT_DEEPGRAM_LANGUAGE;
    this.encoding = options.encoding ?? DEFAULT_DEEPGRAM_ENCODING;
    this.sampleRate = options.sampleRate ?? DEFAULT_DEEPGRAM_SAMPLE_RATE;
    this.interimResults = options.interimResults ?? true;
    this.endpointing = options.endpointing ?? DEFAULT_DEEPGRAM_ENDPOINTING_MS;
    this.utteranceEndMs = options.utteranceEndMs ?? DEFAULT_DEEPGRAM_UTTERANCE_END_MS;
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory;
  }

  async start(): Promise<void> {
    if (this.started && this.socket && this.socket.readyState === SOCKET_OPEN) {
      return;
    }
    if (this.startWait) {
      await this.startWait;
      return;
    }
    this.stopped = false;
    this.startWait = this.openSocket();
    try {
      await this.startWait;
    } finally {
      this.startWait = null;
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.started = false;
    const socket = this.socket;
    this.socket = null;
    this.resetUtterance();
    if (!socket) {
      return;
    }
    try {
      if (socket.readyState === SOCKET_OPEN) {
        socket.send(JSON.stringify({ type: "CloseStream" }));
      }
    } catch {
      // Closing still proceeds if the finalize frame cannot be sent.
    }
    try {
      socket.close();
    } catch {
      // Socket close is best-effort.
    }
  }

  sendAudio(chunk: Uint8Array | ArrayBuffer): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== SOCKET_OPEN || this.stopped) {
      return;
    }
    try {
      socket.send(chunk);
    } catch (error) {
      this.emitError(toError(error, "Failed to send ASR audio."));
    }
  }

  finalize(): void {
    this.sendControl({ type: "Finalize" });
  }

  keepAlive(): void {
    this.sendControl({ type: "KeepAlive" });
  }

  onEvent(listener: Listener<AsrEvent>): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onError(listener: Listener<Error>): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  private async openSocket(): Promise<void> {
    const listenUrl = buildDeepgramListenUrl({
      url: this.url,
      model: this.model,
      language: this.language,
      encoding: this.encoding,
      sampleRate: this.sampleRate,
      interimResults: this.interimResults,
      endpointing: this.endpointing,
      utteranceEndMs: this.utteranceEndMs,
    });
    const protocols = this.apiKey ? ["token", this.apiKey] : undefined;

    let socket: DeepgramWebSocketLike;
    try {
      socket = this.webSocketFactory(listenUrl, protocols);
    } catch (error) {
      const wrapped = toError(error, "Failed to create Deepgram WebSocket.");
      this.emitError(wrapped);
      throw wrapped;
    }

    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const settle = (error?: Error) => {
        if (settled) {
          return;
        }
        settled = true;
        socket.removeEventListener?.("open", onOpen);
        socket.removeEventListener?.("error", onOpenError);
        socket.removeEventListener?.("close", onOpenClose);
        if (error) {
          reject(error);
          return;
        }
        resolve();
      };

      const onOpen = () => {
        this.started = true;
        settle();
      };
      const onOpenError = (event: DeepgramSocketEvent) => {
        const wrapped = toError(event.error ?? event.message, "Deepgram WebSocket connection failed.");
        this.emitError(wrapped);
        settle(wrapped);
      };
      const onOpenClose = () => {
        if (!this.started) {
          const wrapped = new Error("Deepgram WebSocket closed before opening.");
          this.emitError(wrapped);
          settle(wrapped);
        }
      };

      socket.addEventListener("open", onOpen);
      socket.addEventListener("error", onOpenError);
      socket.addEventListener("close", onOpenClose);
      socket.addEventListener("message", (event) => {
        this.handleMessage(event.data);
      });
      socket.addEventListener("error", (event) => {
        if (!this.started) {
          return;
        }
        this.emitError(toError(event.error ?? event.message, "Deepgram WebSocket error."));
      });
      socket.addEventListener("close", () => {
        this.started = false;
        if (this.socket === socket) {
          this.socket = null;
        }
      });

      if (socket.readyState === SOCKET_OPEN) {
        onOpen();
      }
    });
  }

  private handleMessage(data: unknown): void {
    if (this.stopped) {
      return;
    }
    const text = decodeSocketData(data);
    if (text === null) {
      this.emitError(new Error("Deepgram frame was not valid text."));
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      this.emitError(new Error("Deepgram frame was not valid JSON."));
      return;
    }
    if (!parsed || typeof parsed !== "object") {
      this.emitError(new Error("Deepgram frame was not a JSON object."));
      return;
    }
    const frame = parsed as Record<string, unknown>;
    const type = typeof frame.type === "string" ? frame.type : "";
    if (type === "Results") {
      this.handleResults(frame);
      return;
    }
    if (type === "UtteranceEnd") {
      this.handleUtteranceEnd();
    }
  }

  private handleResults(frame: Record<string, unknown>): void {
    const alternative = firstAlternative(frame);
    const transcript = alternative.transcript.trim();
    if (transcript.length === 0) {
      return;
    }
    const isFinal = frame.is_final === true;
    const speechFinal = frame.speech_final === true;
    this.utteranceFinalized = false;

    if (!isFinal) {
      this.unstable = transcript;
      this.latestTranscript = joinTranscript(this.committed, this.unstable);
      this.emitAsrEvent("partial", this.latestTranscript, alternative.confidence, {
        isFinal: false,
        speechFinal: false,
      });
      return;
    }

    this.unstable = "";
    this.committed = commitSegment(this.committed, transcript);
    this.latestTranscript = this.committed;
    if (speechFinal) {
      this.emitFinal(alternative.confidence, { speechFinal: true, utteranceEnd: false });
      return;
    }
    this.emitAsrEvent("partial", this.latestTranscript, alternative.confidence, {
      isFinal: true,
      speechFinal: false,
    });
  }

  private handleUtteranceEnd(): void {
    if (this.utteranceFinalized) {
      return;
    }
    const transcript = this.latestTranscript || this.committed;
    if (transcript.trim().length === 0) {
      return;
    }
    this.emitFinal(undefined, { speechFinal: false, utteranceEnd: true });
  }

  private emitFinal(
    confidence: number | undefined,
    flags: { speechFinal: boolean; utteranceEnd: boolean },
  ): void {
    const transcript = (this.latestTranscript || this.committed).trim();
    if (transcript.length === 0) {
      this.resetUtterance();
      return;
    }
    this.emitAsrEvent("final", transcript, confidence, {
      isFinal: true,
      speechFinal: flags.speechFinal,
      utteranceEnd: flags.utteranceEnd,
    });
    this.utteranceFinalized = true;
    this.resetUtterance();
  }

  private emitAsrEvent(
    type: AsrEvent["type"],
    transcript: string,
    confidence: number | undefined,
    flags: { isFinal?: boolean; speechFinal?: boolean; utteranceEnd?: boolean },
  ): void {
    const language = completeLanguageDetection(transcript);
    const event: AsrEvent = {
      type,
      transcript,
      normalized: normalizeTranscript(transcript),
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      timestamp: new Date().toISOString(),
      ...(confidence !== undefined ? { confidence } : {}),
      ...(flags.isFinal !== undefined ? { isFinal: flags.isFinal } : {}),
      ...(flags.speechFinal !== undefined ? { speechFinal: flags.speechFinal } : {}),
      ...(flags.utteranceEnd !== undefined ? { utteranceEnd: flags.utteranceEnd } : {}),
    };
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  private sendControl(payload: Record<string, string>): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== SOCKET_OPEN || this.stopped) {
      return;
    }
    try {
      socket.send(JSON.stringify(payload));
    } catch (error) {
      this.emitError(toError(error, "Failed to send Deepgram control frame."));
    }
  }

  private emitError(error: Error): void {
    for (const listener of this.errorListeners) {
      try {
        listener(error);
      } catch {
        // Listener failures must not become unhandled rejections.
      }
    }
  }

  private resetUtterance(): void {
    this.committed = "";
    this.unstable = "";
    this.latestTranscript = "";
  }
}

export function buildDeepgramListenUrl(options: {
  url: string;
  model: string;
  language: string;
  encoding: string;
  sampleRate: number;
  interimResults: boolean;
  endpointing: number | boolean;
  utteranceEndMs: number;
}): string {
  const url = new URL(options.url);
  url.searchParams.set("model", options.model);
  url.searchParams.set("language", options.language);
  url.searchParams.set("encoding", options.encoding);
  url.searchParams.set("sample_rate", String(options.sampleRate));
  url.searchParams.set("interim_results", options.interimResults ? "true" : "false");
  if (typeof options.endpointing === "boolean") {
    url.searchParams.set("endpointing", options.endpointing ? "true" : "false");
  } else {
    url.searchParams.set("endpointing", String(options.endpointing));
  }
  if (options.utteranceEndMs > 0) {
    url.searchParams.set("utterance_end_ms", String(options.utteranceEndMs));
  }
  return url.toString();
}

function defaultWebSocketFactory(url: string, protocols?: string[]): DeepgramWebSocketLike {
  const ctor = globalThis.WebSocket;
  if (typeof ctor !== "function") {
    throw new Error("A WebSocket implementation is required for DeepgramAsrProvider.");
  }
  return (protocols && protocols.length > 0 ? new ctor(url, protocols) : new ctor(url)) as DeepgramWebSocketLike;
}

function firstAlternative(frame: Record<string, unknown>): { transcript: string; confidence?: number } {
  const channel = frame.channel;
  if (!channel || typeof channel !== "object") {
    return { transcript: "" };
  }
  const alternatives = (channel as { alternatives?: unknown }).alternatives;
  if (!Array.isArray(alternatives) || alternatives.length === 0) {
    return { transcript: "" };
  }
  const first = alternatives[0];
  if (!first || typeof first !== "object") {
    return { transcript: "" };
  }
  const transcript = (first as { transcript?: unknown }).transcript;
  const confidence = (first as { confidence?: unknown }).confidence;
  return {
    transcript: typeof transcript === "string" ? transcript : "",
    ...(typeof confidence === "number" ? { confidence } : {}),
  };
}

function joinTranscript(base: string, next: string): string {
  const left = base.trim();
  const right = next.trim();
  if (left.length === 0) {
    return right;
  }
  if (right.length === 0) {
    return left;
  }
  return `${left} ${right}`;
}

function commitSegment(base: string, next: string): string {
  const left = base.trim();
  const right = next.trim();
  if (left.length === 0) {
    return right;
  }
  if (right.length === 0 || left === right || left.endsWith(right)) {
    return left;
  }
  return `${left} ${right}`;
}

function decodeSocketData(data: unknown): string | null {
  if (typeof data === "string") {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(data);
  }
  return null;
}

function toError(error: unknown, fallback: string): Error {
  if (error instanceof Error) {
    return error;
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return new Error(error);
  }
  return new Error(fallback);
}
