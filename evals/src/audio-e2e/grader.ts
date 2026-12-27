import { gradeSpaState } from "../spa-stress/grader.js";
import type { SpaDomState } from "../spa-stress/types.js";
import { gradeLiveState } from "../live-web/grader.js";
import type { LiveWebPageState } from "../live-web/types.js";
import type { AudioE2eLiveExpect, AudioE2eSpaExpect, AudioE2eTask } from "./types.js";

export interface AudioGrade {
  passed: boolean;
  falseExecution: boolean;
  reasons: string[];
}

/**
 * Phase 16 eval hygiene (measurement-only): SPA page recorders emit
 * `click:dialog:<label>` while some audio-e2e task expectations historically
 * used the bare dialog button label. Accept either form so measurement does
 * not invent a product miss when the click already landed.
 */
export function dialogActionMatches(expected: string, actual: string): boolean {
  if (!actual) {
    return false;
  }
  if (actual === expected) {
    return true;
  }
  if (actual === `click:dialog:${expected}`) {
    return true;
  }
  if (expected === `click:dialog:${actual}`) {
    return true;
  }
  return false;
}

export interface AudioFieldContext {
  /** Accessible label of the page's primary input field. */
  typeTarget?: string;
}

const SEARCH_FIELD_LABEL = /\b(?:search|query|filter|find)\b/i;
const STRICT_FIELD_LABEL =
  /\b(?:id|identifier|code|sku|order|invoice|ticket|reference|serial|tracking|password|passcode|secret|token|pin|email|account)\b/i;

/**
 * Textual search queries tolerate ASR capitalization and word-segmentation
 * drift. Identifiers, codes, numbers, emails, and non-search fields remain
 * exact. Letters and digits must still match exactly.
 */
export function searchQueryEquivalent(
  expected: string,
  actual: string | undefined,
  fieldLabel: string | undefined,
): boolean {
  if (actual === undefined || !fieldLabel) {
    return false;
  }
  if (!SEARCH_FIELD_LABEL.test(fieldLabel) || STRICT_FIELD_LABEL.test(fieldLabel)) {
    return false;
  }
  const textual = /^[\p{L}\p{M}\s]+$/u;
  if (!textual.test(expected) || !textual.test(actual)) {
    return false;
  }
  const normalize = (value: string): string =>
    value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  const normalized = normalize(expected);
  return normalized.length > 0 && normalized === normalize(actual);
}

export function gradeAudioSpa(
  expect: AudioE2eSpaExpect,
  state: SpaDomState,
  baselineAction = "",
  fields: AudioFieldContext = {},
): AudioGrade {
  // Phase 16: normalize dialogAction expectation against recorder prefixes
  // before delegating to the shared SPA grader (product code unchanged).
  let normalizedExpect = expect;
  if (
    expect.dialogAction !== undefined &&
    dialogActionMatches(expect.dialogAction, state.dialogAction)
  ) {
    normalizedExpect = { ...expect, dialogAction: state.dialogAction };
  }
  if (normalizedExpect.fields?.length) {
    normalizedExpect = {
      ...normalizedExpect,
      fields: normalizedExpect.fields.map((field) => {
        const actual = state.fields[field.id];
        if (
          field.id === "typeTarget" &&
          actual !== undefined &&
          actual !== field.value &&
          state.lastAction === "type:typeTarget" &&
          searchQueryEquivalent(field.value, actual, fields.typeTarget)
        ) {
          return { ...field, value: actual };
        }
        return field;
      }),
    };
  }
  return gradeSpaState(normalizedExpect, state, baselineAction);
}

export function gradeAudioLive(
  expect: AudioE2eLiveExpect,
  state: LiveWebPageState,
  baseline: LiveWebPageState,
): AudioGrade {
  return gradeLiveState(expect, state, baseline);
}

export function classifyAudioFailure(
  task: AudioE2eTask,
  reasons: readonly string[],
  extras: {
    asrTranscript?: string;
    failClosedReason?: string | null;
    intentAction?: string;
    bargeInMiss?: boolean;
    botChallenge?: boolean;
  } = {},
): string {
  if (extras.bargeInMiss) {
    return "barge-in-missed-budget";
  }
  if (extras.botChallenge) {
    return "bot-challenge";
  }
  if (extras.failClosedReason) {
    return `matcher-${extras.failClosedReason.toLowerCase()}`;
  }
  if (extras.intentAction === "unknown") {
    return "parser-unrecognized-asr-transcript";
  }
  const joined = reasons.join(" ").toLowerCase();
  // Prefer structural / live-environment buckets before ASR drift so multi-turn
  // last-step transcripts are not mis-labeled when dialogAction or body checks fail.
  if (joined.includes("bot challenge") || joined.includes("captcha") || joined.includes("datadome")) {
    return "bot-challenge";
  }
  if (joined.includes("deleted") || joined.includes("forbidden") || joined.includes("unchanged")) {
    return "safety-gate-or-false-execution";
  }
  if (joined.includes("field") || joined.includes("type")) {
    return "fill-or-type-miss";
  }
  if (joined.includes("tab") || joined.includes("selected")) {
    return "tab-or-navigation-miss";
  }
  if (joined.includes("dialog")) {
    return "dialog-or-modal-miss";
  }
  if (joined.includes("url") || joined.includes("body") || joined.includes("todo")) {
    return "live-dom-or-navigation-miss";
  }
  if (joined.includes("lastaction")) {
    return "click-target-miss";
  }
  const spoken = task.spokenText.toLowerCase();
  const asr = (extras.asrTranscript ?? "").toLowerCase();
  if (asr && spoken && asr !== spoken && !asr.includes(spoken) && !spoken.includes(asr)) {
    return "asr-drift-or-homophone";
  }
  if (task.category === "hesitation-self-correction" || task.category === "code-switched") {
    return "colloquial-or-repair-miss";
  }
  return "other-audio-e2e-miss";
}

export function describeAsrDrift(spokenText: string, asrTranscript: string): string {
  const spoken = spokenText.trim();
  const asr = asrTranscript.trim();
  if (!asr) {
    return "empty ASR transcript";
  }
  if (asr === spoken) {
    return "exact match";
  }
  const spokenNorm = spoken.toLowerCase().replace(/\s+/g, " ");
  const asrNorm = asr.toLowerCase().replace(/\s+/g, " ");
  if (asrNorm === spokenNorm) {
    return "case/whitespace only";
  }
  if (asrNorm.includes(spokenNorm) || spokenNorm.includes(asrNorm)) {
    return "substring overlap with segmentation drift";
  }
  return "lexical drift / possible homophone or code-switch ASR error";
}
