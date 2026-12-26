import type {
  ActionErrorCode,
  ActionVerb,
  ConfidenceEnvelope,
  FailClosedReasonCode,
  Locale,
  MatchDecision,
} from "@talonlabs/protocol";

export interface FeedbackCandidateView {
  rank: number;
  elementId: string;
  label: string;
  score: number;
}

export interface StructuredUiFeedback {
  locale: Locale;
  severity: "success" | "confirm" | "error" | "info";
  title: string;
  body: string;
  spoken: string;
  ui: {
    title: string;
    body: string;
  };
  decision: MatchDecision | "error";
  failClosedReason: FailClosedReasonCode | null;
  errorCode: ActionErrorCode | null;
  candidates: FeedbackCandidateView[];
  recoverySuggestion: string | null;
}

export interface FeedbackGenerateInput {
  locale: Locale;
  envelope?: ConfidenceEnvelope;
  result?: import("@talonlabs/protocol").ActionResult;
  action?: ActionVerb;
  targetLabel?: string;
}

export interface SpeechPrompt {
  id: string;
  text: string;
  locale: Locale;
}

export interface SpeechOutputQueue {
  readonly pending: readonly SpeechPrompt[];
  readonly speaking: SpeechPrompt | null;
  enqueue(prompt: SpeechPrompt | string): void;
  flush(): void;
  completeCurrent(): void;
  onSpeak(listener: (prompt: SpeechPrompt) => void): () => void;
}
