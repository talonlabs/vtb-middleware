import type { Locale, VoiceInput } from "@talonlabs/protocol";
import type { DetectedLanguage, LanguageDetection } from "./language.js";

export type { VoiceInput };
export type BargeInReason = "user_speech" | "explicit_cancel" | "timeout";

export interface AsrTranscriptEvent extends LanguageDetection {
  transcript: string;
  normalized: string;
  confidence?: number;
  timestamp: string;
}

export interface AsrTranscriptInput {
  transcript: string;
  normalized?: string;
  locale?: Locale;
  detectedLanguages?: DetectedLanguage[];
  codeSwitching?: boolean;
  confidence?: number;
  timestamp?: string;
}

export interface AsrAudioChunk {
  data: Uint8Array | string;
  timestampMs: number;
  energy?: number;
}

export interface StreamingAsrSession {
  readonly sessionId: string;
  pushAudio(chunk: AsrAudioChunk): void;
  endUtterance(): void;
  close(): Promise<void>;
}

export interface StreamingAsrProvider {
  readonly id: string;
  startSession(options: {
    sessionId: string;
    signal?: AbortSignal;
  }): Promise<StreamingAsrSession>;
  onPartial(listener: (event: AsrTranscriptEvent) => void): () => void;
  onFinal(listener: (event: AsrTranscriptEvent) => void): () => void;
  onError(listener: (error: Error) => void): () => void;
  close(): Promise<void>;
}

export interface VadFrame {
  energy: number;
  timestampMs: number;
}

export interface BargeInEvent {
  sessionId: string;
  utteranceId: string;
  reason: BargeInReason;
  abortedAtMs: number;
  latencyMs: number;
  withinBudget: boolean;
}

export interface VoiceTurnActivity {
  actionActive?: boolean;
  ttsActive?: boolean;
}
