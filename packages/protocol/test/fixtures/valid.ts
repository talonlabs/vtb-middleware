import { SCHEMA_VERSION } from "../../src/version.ts";
import {
  EN_CLICK_SUBMIT,
  MIXED_CLICK_SUBMIT,
  ZH_CLICK_LOGIN,
} from "./bilingual.ts";

const TIMESTAMP = "2026-12-24T12:00:00.000Z";

export function languageFromFixture(
  fixture: typeof EN_CLICK_SUBMIT | typeof ZH_CLICK_LOGIN | typeof MIXED_CLICK_SUBMIT,
) {
  return {
    locale: fixture.locale,
    detectedLanguages: [...fixture.detectedLanguages],
    codeSwitching: fixture.codeSwitching,
    rawText: fixture.raw,
    normalizedText: fixture.normalized,
  };
}

export function validVoiceInput(
  fixture: typeof EN_CLICK_SUBMIT | typeof ZH_CLICK_LOGIN | typeof MIXED_CLICK_SUBMIT = EN_CLICK_SUBMIT,
) {
  return {
    schemaVersion: SCHEMA_VERSION,
    sessionId: "sess_1",
    utteranceId: "utt_1",
    sequence: 1,
    kind: "final" as const,
    transcript: {
      raw: fixture.raw,
      normalized: fixture.normalized,
    },
    locale: fixture.locale,
    language: languageFromFixture(fixture),
    bargeIn: { active: false },
    timestamp: TIMESTAMP,
  };
}

export function validIntentIR() {
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_1",
    sessionId: "sess_1",
    utteranceId: "utt_1",
    action: "click" as const,
    target: {
      raw: "Submit",
      normalized: "Submit",
      locale: "en" as const,
      roleHint: "button",
      nameHint: "Submit",
      crossLingual: false,
    },
    parameters: {},
    language: languageFromFixture(EN_CLICK_SUBMIT),
    safety: {
      riskLevel: "low" as const,
      requiresConfirmation: false,
      reasons: [],
    },
  };
}

export function uniqueElement(overrides: Record<string, unknown> = {}) {
  return {
    elementId: "el_submit",
    fingerprint: "fp_submit_v1",
    role: "button",
    accessibleName: "Submit",
    text: "Submit",
    tagName: "button",
    attributes: { id: "submit", type: "submit" },
    boundingBox: { x: 10, y: 20, width: 80, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    duplicateName: {
      ambiguous: false,
      duplicateCount: 1,
      sharedAccessibleName: null,
      disambiguationKeys: [],
    },
    languageHints: {
      accessibleNameLocale: "en" as const,
      textLocale: "en" as const,
    },
    ...overrides,
  };
}

export function validDOMSnapshot() {
  return {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: "snap_1",
    sessionId: "sess_1",
    url: "https://example.test/form",
    title: "Example Form",
    capturedAt: TIMESTAMP,
    viewport: { width: 1280, height: 720 },
    pageLanguage: "en" as const,
    elements: [uniqueElement()],
  };
}

export function validMatchCandidate() {
  return {
    schemaVersion: SCHEMA_VERSION,
    elementId: "el_submit",
    fingerprint: "fp_submit_v1",
    score: 0.96,
    rank: 1,
    reasons: ["accessible name exact match"],
    crossLingual: {
      queryLocale: "en" as const,
      elementLocale: "en" as const,
      strategy: "exact" as const,
      queryText: "Submit",
      matchedText: "Submit",
    },
  };
}

export function validExecuteEnvelope() {
  const candidate = validMatchCandidate();
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_1",
    snapshotId: "snap_1",
    calibratedScore: 0.96,
    decision: "execute" as const,
    failClosedReason: null,
    selectedCandidate: candidate,
    candidates: [candidate],
    thresholds: { executeMin: 0.9, confirmMin: 0.7 },
    policyNotes: ["score above execute threshold"],
  };
}

export function validActionResult() {
  return {
    schemaVersion: SCHEMA_VERSION,
    actionId: "act_1",
    sessionId: "sess_1",
    intentId: "intent_1",
    success: true,
    errorCode: "NONE" as const,
    errorMessage: null,
    aborted: false,
    postAction: {
      url: "https://example.test/done",
      title: "Done",
      snapshotId: "snap_2",
      interactiveElementCount: 3,
    },
    latency: {
      captureMs: 12,
      matchMs: 8,
      executeMs: 20,
      feedbackMs: 4,
      totalMs: 44,
    },
  };
}

export function validTelemetryEvent() {
  return {
    schemaVersion: SCHEMA_VERSION,
    eventId: "evt_1",
    sessionId: "sess_1",
    timestamp: TIMESTAMP,
    signal: "correction" as const,
    intentId: "intent_1",
    decision: "confirm" as const,
    failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED" as const,
    locale: "en" as const,
    redactedUtterance: "click Submit",
    piiRedaction: {
      applied: true as const,
      categoriesRedacted: [],
    },
  };
}
