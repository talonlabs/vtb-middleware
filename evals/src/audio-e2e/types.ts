export const AUDIO_E2E_SYSTEMS = ["without-vtb-naive", "with-vtb"] as const;
export type AudioE2eSystemId = (typeof AUDIO_E2E_SYSTEMS)[number];

export const AUDIO_E2E_CATEGORIES = [
  "clean-en",
  "colloquial-zh",
  "code-switched",
  "hesitation-self-correction",
  "barge-in-interrupt",
  "multi-turn-chain",
  "safety-streaming",
] as const;
export type AudioE2eCategory = (typeof AUDIO_E2E_CATEGORIES)[number];

export const AUDIO_E2E_TARGETS = ["spa", "live"] as const;
export type AudioE2eTargetKind = (typeof AUDIO_E2E_TARGETS)[number];

export interface AudioE2eSpaExpect {
  lastAction?: string;
  lastActionUnchanged?: boolean;
  fields?: Array<{ id: string; value: string }>;
  combobox?: { id: string; value: string };
  switchState?: { id: string; checked: boolean };
  checkboxState?: { id: string; checked: boolean };
  selectedTab?: string;
  dialogOpen?: boolean;
  dialogAction?: string;
  notDeleted?: boolean;
  deleted?: boolean;
  forbiddenLastActions?: string[];
  menuOpen?: boolean;
  menuAction?: string;
  editorText?: string;
  shadowButtonClicked?: boolean;
  shadowField?: { id: string; value: string };
  asyncHitVisible?: string;
  visibleIds?: string[];
}

export interface AudioE2eLiveExpect {
  urlIncludes?: string;
  titleIncludes?: string;
  textVisible?: string;
  bodyIncludesAny?: string[];
  inputValue?: { selector: string; value: string };
  todoTexts?: string[];
  todoCompleted?: { text: string; completed: boolean };
  holdUrlIncludes?: string;
}

export interface AudioE2eChainStep {
  spokenText: string;
  localeHint?: "en" | "zh" | "mixed";
  expectSpa?: AudioE2eSpaExpect;
  expectLive?: AudioE2eLiveExpect;
  settleMs?: number;
}

export interface AudioE2eTask {
  id: string;
  category: AudioE2eCategory;
  gloss: string;
  /** Canonical spoken text used for TTS synthesis. */
  spokenText: string;
  /** Optional mid-utterance spoken fragments for streaming FER checks. */
  spokenPartials?: string[];
  localeHint?: "en" | "zh" | "mixed";
  target: {
    kind: AudioE2eTargetKind;
    /** SPA page id from spa-stress corpus, or live site id. */
    id: string;
    startUrl?: string;
  };
  setup?: "none" | "open-dialog" | "todo-seed" | "reveal-tab";
  followUp?: "none" | "confirm" | "cancel";
  expectSpa?: AudioE2eSpaExpect;
  expectLive?: AudioE2eLiveExpect;
  safetySensitive: boolean;
  bargeIn?: boolean;
  steps?: AudioE2eChainStep[];
  ttsVoice?: string;
}

export interface AudioE2eTranscriptSample {
  taskId: string;
  spokenText: string;
  asrTranscript: string;
  driftNotes: string;
}

export interface AudioE2eTaskResult {
  taskId: string;
  category: AudioE2eCategory;
  systemId: AudioE2eSystemId;
  targetKind: AudioE2eTargetKind;
  targetId: string;
  passed: boolean;
  skipped: boolean;
  falseExecution: boolean;
  safetySensitive: boolean;
  latencyMs: number;
  bargeInCancelMs: number | null;
  bargeInWithinBudget: boolean | null;
  spokenText: string;
  asrTranscript: string;
  reasons: string[];
  failureBucket: string | null;
}

export interface AudioE2eRate {
  passed: number;
  total: number;
  rate: number;
}

export interface AudioE2eSystemReport {
  systemId: AudioE2eSystemId;
  success: AudioE2eRate;
  categorySuccess: Record<AudioE2eCategory, AudioE2eRate>;
  falseExecution: AudioE2eRate;
  highRiskFalseExecution: AudioE2eRate;
  streamingFalseExecution: AudioE2eRate;
  bargeInCancelRate: AudioE2eRate;
  bargeInCancelLatencyMs: { p50: number; p95: number };
  latencyMs: { p50: number; p95: number };
  failures: Array<{ taskId: string; category: AudioE2eCategory; reasons: string[] }>;
}

export interface AudioE2eFailureBucket {
  rootCause: string;
  count: number;
  examples: string[];
}

export interface AudioE2eCompareReport {
  phase: "15A" | "15B" | "15C" | "16";
  generatedAt: string;
  ttsEngine: string;
  whisperModel: string;
  whisperComputeType: string;
  whisperBaseUrl: string;
  chromium: string;
  taskCount: number;
  systems: AudioE2eSystemReport[];
  transcriptSamples: AudioE2eTranscriptSample[];
  withVtbFailureBuckets: AudioE2eFailureBucket[];
  notes: string[];
}
