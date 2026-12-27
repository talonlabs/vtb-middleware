export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/voice-io" as const;

export {
  completeLanguageDetection,
  detectLanguage,
  normalizeTranscript,
  type DetectedLanguage,
  type LanguageDetection,
} from "./language.js";
export {
  DeepgramAsrProvider,
  DEFAULT_DEEPGRAM_ENCODING,
  DEFAULT_DEEPGRAM_ENDPOINTING_MS,
  DEFAULT_DEEPGRAM_LANGUAGE,
  DEFAULT_DEEPGRAM_LISTEN_URL,
  DEFAULT_DEEPGRAM_MODEL,
  DEFAULT_DEEPGRAM_SAMPLE_RATE,
  DEFAULT_DEEPGRAM_UTTERANCE_END_MS,
  buildDeepgramListenUrl,
  type DeepgramAsrProviderOptions,
  type DeepgramLanguage,
  type DeepgramSocketEvent,
  type DeepgramWebSocketFactory,
  type DeepgramWebSocketLike,
} from "./deepgram-asr-provider.js";
export {
  HttpTtsProvider,
  DEFAULT_TTS_BASE_URL,
  DEFAULT_TTS_FORMAT,
  DEFAULT_TTS_MODEL,
  DEFAULT_TTS_SPEED,
  DEFAULT_TTS_VOICE,
  buildSpeechUrl,
  type FetchLike,
  type FetchLikeResponse,
  type HttpTtsProviderOptions,
} from "./http-tts-provider.js";
export { MockAsrProvider } from "./mock-asr-provider.js";
export {
  WhisperHttpAsrProvider,
  DEFAULT_WHISPER_BASE_URL,
  DEFAULT_WHISPER_MAX_UTTERANCE_MS,
  DEFAULT_WHISPER_MODEL,
  DEFAULT_WHISPER_PARTIAL_INTERVAL_MS,
  DEFAULT_WHISPER_SAMPLE_RATE,
  buildTranscriptionsUrl,
  encodePcm16MonoWav,
  isNearSilentPcm,
  pcmFrameEnergy,
  type WhisperFetchLike,
  type WhisperFetchLikeResponse,
  type WhisperHttpAsrProviderOptions,
} from "./whisper-http-asr-provider.js";
export type {
  AsrContextUpdate,
  AsrFallbackPolicy,
  AsrEvent,
  AsrEventType,
  AsrProvider,
  TtsAudioMeta,
  TtsProvider,
  TtsSpeakMeta,
} from "./providers.js";
export type {
  AsrAudioChunk,
  AsrTranscriptEvent,
  AsrTranscriptInput,
  BargeInEvent,
  BargeInReason,
  StreamingAsrProvider,
  StreamingAsrSession,
  VadFrame,
  VoiceInput,
  VoiceTurnActivity,
} from "./types.js";
export {
  DEFAULT_SILENCE_TIMEOUT_MS,
  DEFAULT_SPEECH_ENERGY_THRESHOLD,
  VoiceActivityDetector,
  type VadConfig,
  type VadTransition,
} from "./vad.js";
export {
  BARGE_IN_BUDGET_MS,
  VoiceTurnController,
  type VoiceTurnControllerOptions,
} from "./voice-turn-controller.js";
