import type { BrowserAdapter, ConnectOptions, MockBrowserAdapterOptions, MockPage } from "@talonlabs/adapter-spi";
import type { AgentBrowserAdapterOptions } from "@talonlabs/adapter-agent-browser";
import type { CdpBrowserAdapterOptions } from "@talonlabs/adapter-cdp";
import type { PlaywrightBrowserAdapterOptions } from "@talonlabs/adapter-playwright";
import type {
  ElementMatcher,
  FeedbackSink,
  IntentNormalizer,
  PendingConfirmation,
  RuntimeLifecycleState,
  RuntimeTimeouts,
  TurnOutcome,
} from "@talonlabs/core";
import type { Locale, TelemetryEvent, VoiceInput } from "@talonlabs/protocol";
import type { StructuredUiFeedback } from "@talonlabs/feedback";
import type { AsrProvider, TtsProvider } from "@talonlabs/voice-io";
import type { SessionMemorySnapshot } from "./session-memory.js";

export const ADAPTER_PRESETS = ["mock", "playwright", "agent-browser", "cdp"] as const;
export type AdapterPreset = (typeof ADAPTER_PRESETS)[number];

export interface VoiceBrowserHooks {
  onFeedback?: (feedback: StructuredUiFeedback, result: VoiceTurnResult) => void;
  onSpeech?: (spoken: string, result: VoiceTurnResult) => void;
  onStateChange?: (state: RuntimeLifecycleState, previous: RuntimeLifecycleState | null) => void;
  onTelemetry?: (event: TelemetryEvent) => void;
}

export interface CreateVoiceBrowserOptions {
  adapter?: AdapterPreset | BrowserAdapter;
  sessionId?: string;
  autoConnect?: boolean;
  connect?: Omit<ConnectOptions, "sessionId">;
  page?: MockPage;
  mock?: MockBrowserAdapterOptions;
  playwright?: PlaywrightBrowserAdapterOptions;
  agentBrowser?: AgentBrowserAdapterOptions;
  cdp?: CdpBrowserAdapterOptions;
  intentNormalizer?: IntentNormalizer;
  elementMatcher?: ElementMatcher;
  feedbackSink?: FeedbackSink;
  timeouts?: Partial<RuntimeTimeouts>;
  onFeedback?: VoiceBrowserHooks["onFeedback"];
  onSpeech?: VoiceBrowserHooks["onSpeech"];
  onStateChange?: VoiceBrowserHooks["onStateChange"];
  onTelemetry?: VoiceBrowserHooks["onTelemetry"];
}

export interface SpeakOptions {
  signal?: AbortSignal;
  localeHint?: Locale;
}

export interface VoiceTurnResult extends TurnOutcome {
  utterance: string;
  spoken: string | null;
  feedback: StructuredUiFeedback | null;
  pendingConfirmationId: string | null;
  superseded?: boolean;
}

export interface StreamTranscriptMeta {
  locale?: Locale;
  confidence?: number;
  timestamp?: string;
}

export interface StreamPartialEvent {
  text: string;
  normalized: string;
  locale: Locale;
  sequence: number;
  utteranceId: string;
  snapshotWarmed: boolean;
  confidence?: number;
}

export interface StreamTurnStartEvent {
  utteranceId: string;
  text: string;
  locale: Locale;
}

export interface StreamBargeInEvent {
  reason: "user_speech" | "explicit_cancel" | "timeout";
  utteranceId: string | null;
  canceledSpeech: boolean;
  abortedTurn: boolean;
}

export interface CreateStreamOptions {
  prefetchSnapshots?: boolean;
  /**
   * When true (default), refresh a bounded DOM-contextual ASR prompt on the
   * attached AsrProvider whenever snapshots are available. Disable only for
   * providers that reject prompts or for controlled experiments.
   */
  domAsrContext?: boolean;
  /**
   * When true (default), retry an unrecognized final transcript in the other
   * supported language (English or Chinese) if the ASR language is automatic.
   */
  bilingualAsrFallback?: boolean;
  asr?: AsrProvider;
  tts?: TtsProvider;
  cancelSpeech?: () => void | Promise<void>;
  onPartial?: (event: StreamPartialEvent) => void;
  onTurnStart?: (event: StreamTurnStartEvent) => void;
  onTurnComplete?: (result: VoiceTurnResult) => void;
  onBargeIn?: (event: StreamBargeInEvent) => void;
  onError?: (error: Error) => void;
}

export interface VoiceStreamSession {
  readonly sessionId: string;
  /** Resolves once external ASR/TTS hooks are attached and the turn controller is started. */
  ready(): Promise<void>;
  pushPartial(text: string, meta?: StreamTranscriptMeta): Promise<StreamPartialEvent>;
  pushFinal(text: string, meta?: StreamTranscriptMeta): Promise<VoiceTurnResult>;
  interrupt(reason?: "user_speech" | "explicit_cancel" | "timeout"): Promise<void>;
  close(): Promise<void>;
  isClosed(): boolean;
  getPartial(): StreamPartialEvent | null;
}

export interface VoiceBrowser {
  readonly sessionId: string;
  readonly adapter: BrowserAdapter;
  readonly adapterId: string;
  speak(utterance: string | VoiceInput, options?: SpeakOptions): Promise<VoiceTurnResult>;
  confirm(): Promise<VoiceTurnResult>;
  cancel(): Promise<VoiceTurnResult>;
  abort(reason?: "user_speech" | "explicit_cancel" | "timeout"): Promise<void>;
  createStream(options?: CreateStreamOptions): VoiceStreamSession;
  close(): Promise<void>;
  getState(): RuntimeLifecycleState;
  getPendingConfirmation(): PendingConfirmation | null;
  getPendingConfirmationId(): string | null;
  getSessionState(): SessionMemorySnapshot;
}

export type {
  BrowserAdapter,
  ConnectOptions,
  MockPage,
  PendingConfirmation,
  RuntimeLifecycleState,
  TurnOutcome,
  VoiceInput,
};
