import {
  SCHEMA_VERSION,
  type ConfidenceEnvelope,
  type IntentIR,
  type MatchCandidate,
  type VoiceInput,
} from "@talonlabs/protocol";
import {
  CONFORMANCE_FINGERPRINTS,
  MockBrowserAdapter,
} from "@talonlabs/adapter-spi";
import type {
  ElementMatcher,
  FeedbackEvent,
  FeedbackSink,
  IntentNormalizer,
  PluginContext,
  TelemetrySink,
} from "../src/index.ts";
import type { TelemetryEvent } from "@talonlabs/protocol";

export const SESSION_ID = "sess_core_1";
export const TIMESTAMP = "2026-12-24T12:00:00.000Z";

export function englishLanguage(raw: string, normalized: string) {
  return {
    locale: "en" as const,
    detectedLanguages: ["en"] as Array<"en" | "zh">,
    codeSwitching: false,
    rawText: raw,
    normalizedText: normalized,
  };
}

export function validVoiceInput(
  overrides: Partial<VoiceInput> & {
    raw?: string;
    normalized?: string;
  } = {},
): VoiceInput {
  const raw = overrides.raw ?? "click the Submit button";
  const normalized = overrides.normalized ?? "click Submit";
  const language = overrides.language ?? englishLanguage(raw, normalized);
  return {
    schemaVersion: SCHEMA_VERSION,
    sessionId: overrides.sessionId ?? SESSION_ID,
    utteranceId: overrides.utteranceId ?? "utt_1",
    sequence: overrides.sequence ?? 1,
    kind: overrides.kind ?? "final",
    transcript: overrides.transcript ?? { raw, normalized },
    locale: overrides.locale ?? "en",
    language,
    bargeIn: overrides.bargeIn ?? { active: false },
    timestamp: overrides.timestamp ?? TIMESTAMP,
  };
}

export function clickSubmitIntent(overrides: Partial<IntentIR> = {}): IntentIR {
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: overrides.intentId ?? "intent_1",
    sessionId: overrides.sessionId ?? SESSION_ID,
    utteranceId: overrides.utteranceId ?? "utt_1",
    action: overrides.action ?? "click",
    target: overrides.target === undefined
      ? {
          raw: "Submit",
          normalized: "Submit",
          locale: "en",
          roleHint: "button",
          nameHint: "Submit",
          crossLingual: false,
        }
      : overrides.target,
    parameters: overrides.parameters ?? {},
    language: overrides.language ?? englishLanguage("click the Submit button", "click Submit"),
    safety: overrides.safety ?? {
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    },
  };
}

export function submitCandidate(overrides: Partial<MatchCandidate> = {}): MatchCandidate {
  return {
    schemaVersion: SCHEMA_VERSION,
    elementId: overrides.elementId ?? "el_submit",
    fingerprint: overrides.fingerprint ?? CONFORMANCE_FINGERPRINTS.submit,
    score: overrides.score ?? 0.96,
    rank: overrides.rank ?? 1,
    reasons: overrides.reasons ?? ["accessible name exact match"],
    crossLingual: overrides.crossLingual ?? {
      queryLocale: "en",
      elementLocale: "en",
      strategy: "exact",
      queryText: "Submit",
      matchedText: "Submit",
    },
  };
}

export function executeEnvelope(
  overrides: Partial<ConfidenceEnvelope> = {},
): ConfidenceEnvelope {
  const candidate = overrides.selectedCandidate ?? submitCandidate();
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: overrides.intentId ?? "intent_1",
    snapshotId: overrides.snapshotId ?? "snap_mock_1",
    calibratedScore: overrides.calibratedScore ?? 0.96,
    decision: "execute",
    failClosedReason: null,
    selectedCandidate: candidate,
    candidates: overrides.candidates ?? (candidate ? [candidate] : []),
    thresholds: overrides.thresholds ?? { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: overrides.policyNotes ?? ["score above execute threshold"],
  };
}

export function confirmEnvelope(
  overrides: Partial<ConfidenceEnvelope> = {},
): ConfidenceEnvelope {
  const candidate = overrides.selectedCandidate ?? submitCandidate({ score: 0.78 });
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: overrides.intentId ?? "intent_1",
    snapshotId: overrides.snapshotId ?? "snap_mock_1",
    calibratedScore: overrides.calibratedScore ?? 0.78,
    decision: "confirm",
    failClosedReason: overrides.failClosedReason ?? "HIGH_RISK_CONFIRMATION_REQUIRED",
    selectedCandidate: candidate,
    candidates: overrides.candidates ?? (candidate ? [candidate] : []),
    thresholds: overrides.thresholds ?? { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: overrides.policyNotes ?? ["medium confidence requires confirmation"],
  };
}

export function rejectEnvelope(
  overrides: Partial<ConfidenceEnvelope> = {},
): ConfidenceEnvelope {
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: overrides.intentId ?? "intent_1",
    snapshotId: overrides.snapshotId ?? "snap_mock_1",
    calibratedScore: overrides.calibratedScore ?? 0.21,
    decision: "reject",
    failClosedReason: overrides.failClosedReason ?? "LOW_CONFIDENCE",
    selectedCandidate: overrides.selectedCandidate ?? null,
    candidates: overrides.candidates ?? [],
    thresholds: overrides.thresholds ?? { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: overrides.policyNotes ?? ["score below confirm threshold"],
  };
}

export function createNormalizer(
  intent: IntentIR | ((input: VoiceInput, context: PluginContext) => Promise<IntentIR> | IntentIR),
): IntentNormalizer {
  return {
    async normalize(input, context) {
      if (typeof intent === "function") {
        return intent(input, context);
      }
      return intent;
    },
  };
}

export function createMatcher(
  envelope:
    | ConfidenceEnvelope
    | ((
        intent: IntentIR,
        snapshotId: string,
        context: PluginContext,
      ) => Promise<ConfidenceEnvelope> | ConfidenceEnvelope),
): ElementMatcher {
  return {
    async match(intent, snapshot, context) {
      if (typeof envelope === "function") {
        return envelope(intent, snapshot.snapshotId, context);
      }
      return { ...envelope, intentId: intent.intentId, snapshotId: snapshot.snapshotId };
    },
  };
}

export class RecordingFeedbackSink implements FeedbackSink {
  readonly events: FeedbackEvent[] = [];

  async emit(event: FeedbackEvent): Promise<void> {
    this.events.push(event);
  }
}

export class RecordingTelemetrySink implements TelemetrySink {
  readonly events: TelemetryEvent[] = [];

  async emit(event: TelemetryEvent): Promise<void> {
    this.events.push(event);
  }
}

export async function connectedMockAdapter(
  options: ConstructorParameters<typeof MockBrowserAdapter>[0] = {},
): Promise<MockBrowserAdapter> {
  const adapter = new MockBrowserAdapter(options);
  await adapter.connect({ sessionId: SESSION_ID });
  return adapter;
}

export function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}
