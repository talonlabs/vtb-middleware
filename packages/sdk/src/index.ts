export { createVoiceBrowser } from "./create-voice-browser.js";
export { SdkError, SDK_ERROR_CODES, isSdkError, type SdkErrorCode } from "./errors.js";
export { DEFAULT_SDK_PAGE, DEFAULT_SDK_FINGERPRINTS } from "./default-page.js";
export { buildVoiceInput } from "./voice-input.js";
export { createSdkIntentNormalizer, parseCommand, cleanUtterance } from "./intent-normalizer.js";
export { classifySpokenResolution, parseRepairHint, extractClickOrdinal, isRepairFollowUp } from "./phrases.js";
export {
  normalizeSpokenDictation,
  normalizeAsrTypedPayload,
  looksLikeSpokenEmail,
} from "./dictation.js";
export { resolveBareSelectTarget, resolveBareTypeTarget, splitConcatenatedFieldValue } from "./select-target.js";
export {
  preprocessSpokenUtterance,
  resolveSelfCorrection,
  isCancelUtterance,
  repairStutteredCommandVerb,
  repairAsrTypeCommandDrift,
  dedupeRestartedAsrTranscript,
} from "./spoken-language.js";
export { buildDomAsrContextPrompt } from "./asr-context-prompt.js";
export { ADAPTER_PRESETS, type AdapterPreset } from "./types.js";
export { createVoiceStreamSession } from "./stream-session.js";
export type {
  CreateVoiceBrowserOptions,
  SpeakOptions,
  VoiceBrowser,
  VoiceTurnResult,
  VoiceBrowserHooks,
  BrowserAdapter,
  ConnectOptions,
  MockPage,
  PendingConfirmation,
  RuntimeLifecycleState,
  TurnOutcome,
  VoiceInput,
  CreateStreamOptions,
  StreamTranscriptMeta,
  StreamPartialEvent,
  StreamTurnStartEvent,
  StreamBargeInEvent,
  VoiceStreamSession,
} from "./types.js";
export type { SessionMemorySnapshot, SessionTurnRecord } from "./session-memory.js";
export type { StructuredUiFeedback } from "@talonlabs/feedback";
export type { SdkFeedbackSink } from "./feedback.js";
export type {
  AsrEvent,
  AsrEventType,
  AsrProvider,
  TtsAudioMeta,
  TtsProvider,
  TtsSpeakMeta,
} from "@talonlabs/voice-io";

export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/sdk" as const;
