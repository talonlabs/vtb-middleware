import type { Locale } from "@talonlabs/protocol";
import type { DetectedLanguage, LanguageDetection } from "./language.js";

export type AsrEventType = "partial" | "final" | "speech_start";

export interface AsrEvent extends LanguageDetection {
  type: AsrEventType;
  transcript: string;
  normalized: string;
  confidence?: number;
  timestamp: string;
  isFinal?: boolean;
  speechFinal?: boolean;
  utteranceEnd?: boolean;
  /** Frame energy that triggered a VAD speech_start event, when available. */
  energy?: number;
}

export interface AsrContextUpdate {
  prompt?: string;
  language?: string | null;
}

/**
 * Selects an alternative decoding language for a final transcript, and decides
 * whether the alternative transcript should replace the original one.
 */
export interface AsrFallbackPolicy {
  languageFor(transcript: string, configuredLanguage?: string): string | null;
  accept(original: string, alternative: string): boolean;
  promptFor?(primaryPrompt: string | undefined, language: string): string | undefined;
}

export interface AsrProvider {
  readonly id: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  sendAudio(chunk: Uint8Array | ArrayBuffer): void;
  finalize(): void;
  keepAlive(): void;
  onEvent(listener: (event: AsrEvent) => void): () => void;
  onError(listener: (error: Error) => void): () => void;
  /**
   * Optional: refresh the contextual ASR prompt used by providers that support
   * initial_prompt / keywords (e.g. Whisper). Default-on middleware builds this
   * from the live DOM so page vocabulary steers recognition.
   */
  setContextPrompt?(prompt: string): void;
  /** Optional: update prompt and/or language hint for subsequent transcriptions. */
  updateContext?(ctx: AsrContextUpdate): void;
  /** Optional: retry unrecognized final transcripts in another supported language. */
  setFallbackPolicy?(policy: AsrFallbackPolicy | null): void;
}

export interface TtsSpeakMeta {
  locale?: Locale;
  voice?: string;
  format?: string;
}

export interface TtsAudioMeta {
  text: string;
  model: string;
  voice: string;
  format: string;
  contentType: string | null;
  locale?: Locale;
}

export interface TtsProvider {
  readonly id: string;
  readonly speaking: boolean;
  speak(text: string, meta?: TtsSpeakMeta): Promise<void>;
  cancel(): void | Promise<void>;
  isSpeaking(): boolean;
}

export type { DetectedLanguage };
