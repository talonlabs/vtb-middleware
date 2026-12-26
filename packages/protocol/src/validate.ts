import type { ZodTypeAny } from "zod";
import { ProtocolValidationError } from "./errors.js";
import { findForbiddenPiiInPayload } from "./pii.js";
import { SCHEMA_VERSION } from "./version.js";
import {
  ActionResultSchema,
  ConfidenceEnvelopeSchema,
  DOMSnapshotSchema,
  IntentIRSchema,
  MatchCandidateSchema,
  TelemetryEventSchema,
  VoiceInputSchema,
  type ActionResult,
  type ConfidenceEnvelope,
  type DOMSnapshot,
  type IntentIR,
  type MatchCandidate,
  type TelemetryEvent,
  type VoiceInput,
} from "./schemas.js";

function parseWith<T>(schema: ZodTypeAny, payload: unknown, label: string): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`,
    );
    throw new ProtocolValidationError(`Invalid ${label}`, issues);
  }
  return result.data as T;
}

export function parseVoiceInput(payload: unknown): VoiceInput {
  return parseWith<VoiceInput>(VoiceInputSchema, payload, "VoiceInput");
}

export function parseIntentIR(payload: unknown): IntentIR {
  return parseWith<IntentIR>(IntentIRSchema, payload, "IntentIR");
}

const DOM_SNAPSHOT_KEYS: Record<string, true> = {
  schemaVersion: true,
  snapshotId: true,
  sessionId: true,
  url: true,
  title: true,
  capturedAt: true,
  viewport: true,
  elements: true,
  pageLanguage: true,
};

const INTERACTIVE_ELEMENT_KEYS: Record<string, true> = {
  elementId: true,
  fingerprint: true,
  role: true,
  accessibleName: true,
  text: true,
  tagName: true,
  attributes: true,
  boundingBox: true,
  visible: true,
  enabled: true,
  focused: true,
  duplicateName: true,
  languageHints: true,
};

const VIEWPORT_KEYS: Record<string, true> = { width: true, height: true };
const BOUNDING_BOX_KEYS: Record<string, true> = {
  x: true,
  y: true,
  width: true,
  height: true,
};
const DUPLICATE_NAME_KEYS: Record<string, true> = {
  ambiguous: true,
  duplicateCount: true,
  sharedAccessibleName: true,
  disambiguationKeys: true,
};
const LANGUAGE_HINT_KEYS: Record<string, true> = {
  accessibleNameLocale: true,
  textLocale: true,
};
const LOCALE_VALUES: Record<string, true> = { en: true, zh: true, mixed: true };
const PAGE_LANGUAGE_VALUES: Record<string, true> = {
  en: true,
  zh: true,
  mixed: true,
  unknown: true,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyAllowedKeys(
  value: Record<string, unknown>,
  allowed: Record<string, true>,
): boolean {
  for (const key of Object.keys(value)) {
    if (allowed[key] !== true) {
      return false;
    }
  }
  return true;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isOptionalLocale(value: unknown): boolean {
  return typeof value === "string" && LOCALE_VALUES[value] === true;
}

function isValidDuplicateName(value: unknown): boolean {
  if (!isPlainRecord(value) || !hasOnlyAllowedKeys(value, DUPLICATE_NAME_KEYS)) {
    return false;
  }
  if (
    typeof value.ambiguous !== "boolean" ||
    typeof value.duplicateCount !== "number" ||
    !Number.isInteger(value.duplicateCount) ||
    value.duplicateCount < 0
  ) {
    return false;
  }
  if (
    value.sharedAccessibleName !== null &&
    typeof value.sharedAccessibleName !== "string"
  ) {
    return false;
  }
  if (
    !Array.isArray(value.disambiguationKeys) ||
    !value.disambiguationKeys.every((key) => typeof key === "string")
  ) {
    return false;
  }
  if (value.ambiguous && value.duplicateCount < 2) {
    return false;
  }
  if (!value.ambiguous && value.duplicateCount > 1) {
    return false;
  }
  return true;
}

function isValidInteractiveElement(value: unknown): boolean {
  if (!isPlainRecord(value) || !hasOnlyAllowedKeys(value, INTERACTIVE_ELEMENT_KEYS)) {
    return false;
  }
  if (
    typeof value.elementId !== "string" ||
    value.elementId.length === 0 ||
    typeof value.fingerprint !== "string" ||
    value.fingerprint.length === 0 ||
    typeof value.role !== "string" ||
    value.role.length === 0 ||
    typeof value.accessibleName !== "string" ||
    typeof value.text !== "string" ||
    typeof value.tagName !== "string" ||
    value.tagName.length === 0 ||
    typeof value.visible !== "boolean" ||
    typeof value.enabled !== "boolean" ||
    typeof value.focused !== "boolean"
  ) {
    return false;
  }
  if (!isPlainRecord(value.attributes)) {
    return false;
  }
  for (const attribute of Object.values(value.attributes)) {
    if (typeof attribute !== "string") {
      return false;
    }
  }
  if (
    !isPlainRecord(value.boundingBox) ||
    !hasOnlyAllowedKeys(value.boundingBox, BOUNDING_BOX_KEYS) ||
    !isFiniteNumber(value.boundingBox.x) ||
    !isFiniteNumber(value.boundingBox.y) ||
    !isFiniteNumber(value.boundingBox.width) ||
    !isFiniteNumber(value.boundingBox.height) ||
    value.boundingBox.width < 0 ||
    value.boundingBox.height < 0
  ) {
    return false;
  }
  if (!isValidDuplicateName(value.duplicateName)) {
    return false;
  }
  if (Object.hasOwn(value, "languageHints")) {
    const hints = value.languageHints;
    if (!isPlainRecord(hints) || !hasOnlyAllowedKeys(hints, LANGUAGE_HINT_KEYS)) {
      return false;
    }
    if (Object.hasOwn(hints, "accessibleNameLocale") && !isOptionalLocale(hints.accessibleNameLocale)) {
      return false;
    }
    if (Object.hasOwn(hints, "textLocale") && !isOptionalLocale(hints.textLocale)) {
      return false;
    }
  }
  return true;
}

function isFastValidDOMSnapshot(payload: unknown): payload is DOMSnapshot {
  if (!isPlainRecord(payload) || !hasOnlyAllowedKeys(payload, DOM_SNAPSHOT_KEYS)) {
    return false;
  }
  if (
    payload.schemaVersion !== SCHEMA_VERSION ||
    typeof payload.snapshotId !== "string" ||
    payload.snapshotId.length === 0 ||
    typeof payload.sessionId !== "string" ||
    payload.sessionId.length === 0 ||
    typeof payload.url !== "string" ||
    payload.url.length === 0 ||
    typeof payload.title !== "string" ||
    typeof payload.capturedAt !== "string" ||
    payload.capturedAt.length === 0 ||
    Number.isNaN(Date.parse(payload.capturedAt))
  ) {
    return false;
  }
  if (
    !isPlainRecord(payload.viewport) ||
    !hasOnlyAllowedKeys(payload.viewport, VIEWPORT_KEYS) ||
    !isFiniteNumber(payload.viewport.width) ||
    !isFiniteNumber(payload.viewport.height) ||
    payload.viewport.width <= 0 ||
    payload.viewport.height <= 0
  ) {
    return false;
  }
  if (Object.hasOwn(payload, "pageLanguage")) {
    if (
      typeof payload.pageLanguage !== "string" ||
      PAGE_LANGUAGE_VALUES[payload.pageLanguage] !== true
    ) {
      return false;
    }
  }
  if (!Array.isArray(payload.elements)) {
    return false;
  }
  const elementIds = new Set<string>();
  const fingerprints = new Set<string>();
  const nameCounts = new Map<string, number>();
  for (const element of payload.elements) {
    if (!isValidInteractiveElement(element)) {
      return false;
    }
    const typed = element as Record<string, unknown>;
    const elementId = typed.elementId as string;
    const fingerprint = typed.fingerprint as string;
    if (elementIds.has(elementId) || fingerprints.has(fingerprint)) {
      return false;
    }
    elementIds.add(elementId);
    fingerprints.add(fingerprint);
    const accessibleName = typed.accessibleName as string;
    if (accessibleName.length > 0) {
      nameCounts.set(accessibleName, (nameCounts.get(accessibleName) ?? 0) + 1);
    }
  }
  for (const element of payload.elements) {
    const typed = element as Record<string, unknown>;
    const accessibleName = typed.accessibleName as string;
    const count = nameCounts.get(accessibleName) ?? 0;
    if (count > 1) {
      const duplicate = typed.duplicateName as { ambiguous: boolean };
      if (!duplicate.ambiguous) {
        return false;
      }
    }
  }
  return true;
}

export function parseDOMSnapshot(payload: unknown): DOMSnapshot {
  if (isFastValidDOMSnapshot(payload)) {
    return payload;
  }
  return parseWith<DOMSnapshot>(DOMSnapshotSchema, payload, "DOMSnapshot");
}

export function parseMatchCandidate(payload: unknown): MatchCandidate {
  return parseWith<MatchCandidate>(MatchCandidateSchema, payload, "MatchCandidate");
}

export function parseConfidenceEnvelope(payload: unknown): ConfidenceEnvelope {
  return parseWith<ConfidenceEnvelope>(ConfidenceEnvelopeSchema, payload, "ConfidenceEnvelope");
}

export function parseActionResult(payload: unknown): ActionResult {
  return parseWith<ActionResult>(ActionResultSchema, payload, "ActionResult");
}

export function parseTelemetryEvent(payload: unknown): TelemetryEvent {
  const event = parseWith<TelemetryEvent>(TelemetryEventSchema, payload, "TelemetryEvent");
  const leaked = findForbiddenPiiInPayload(event);
  if (leaked.length > 0) {
    throw new ProtocolValidationError("TelemetryEvent contains forbidden PII", leaked);
  }
  return event;
}

export function safeParseVoiceInput(payload: unknown) {
  return VoiceInputSchema.safeParse(payload);
}

export function safeParseIntentIR(payload: unknown) {
  return IntentIRSchema.safeParse(payload);
}

export function safeParseDOMSnapshot(payload: unknown) {
  return DOMSnapshotSchema.safeParse(payload);
}

export function safeParseConfidenceEnvelope(payload: unknown) {
  return ConfidenceEnvelopeSchema.safeParse(payload);
}

export function safeParseActionResult(payload: unknown) {
  return ActionResultSchema.safeParse(payload);
}

export function safeParseTelemetryEvent(payload: unknown) {
  const parsed = TelemetryEventSchema.safeParse(payload);
  if (!parsed.success) {
    return parsed;
  }
  const leaked = findForbiddenPiiInPayload(parsed.data);
  if (leaked.length > 0) {
    return {
      success: false as const,
      error: {
        issues: leaked.map((category) => ({
          path: ["redactedUtterance"],
          message: `forbidden PII category: ${category}`,
        })),
      },
    };
  }
  return parsed;
}
