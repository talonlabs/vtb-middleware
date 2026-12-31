import {
  SCHEMA_VERSION,
  detectForbiddenPii,
  parseTelemetryEvent,
  type FailClosedReasonCode,
  type Locale,
  type MatchDecision,
  type TelemetryEvent,
  type TelemetrySignal,
} from "@talonlabs/protocol";

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g;
const CARD_PATTERN = /\b(?:\d[ -]*?){13,19}\b/g;
const TOKEN_PATTERN =
  /\b(?:bearer\s+[A-Za-z0-9\-._~+/]+=*|sk-[A-Za-z0-9_-]{8,}|pk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|api[_-]?key\s*[:=]\s*\S+|token\s*[:=]\s*\S+)/gi;
const PASSWORD_PATTERN = /\b(?:password|passwd|pwd)\s*[:=]\s*\S+/gi;

export interface RedactedUtterance {
  redactedUtterance: string;
  categoriesRedacted: Array<"password" | "token" | "card_number" | "email" | "phone">;
}

export function redactUtterance(raw: string): RedactedUtterance {
  const categoriesRedacted = detectForbiddenPii(raw);
  let redactedUtterance = raw
    .replace(PASSWORD_PATTERN, "[REDACTED_PASSWORD]")
    .replace(TOKEN_PATTERN, "[REDACTED_TOKEN]")
    .replace(CARD_PATTERN, "[REDACTED_CARD]")
    .replace(EMAIL_PATTERN, "[REDACTED_EMAIL]")
    .replace(PHONE_PATTERN, "[REDACTED_PHONE]");

  if (detectForbiddenPii(redactedUtterance).length > 0) {
    redactedUtterance = "[REDACTED]";
  }

  return { redactedUtterance, categoriesRedacted };
}

export function buildTelemetryEvent(input: {
  eventId: string;
  sessionId: string;
  timestamp: string;
  signal: TelemetrySignal;
  intentId: string | null;
  decision: MatchDecision | null;
  failClosedReason: FailClosedReasonCode | null;
  locale: Locale;
  utterance: string;
}): TelemetryEvent {
  const redacted = redactUtterance(input.utterance);
  return parseTelemetryEvent({
    schemaVersion: SCHEMA_VERSION,
    eventId: input.eventId,
    sessionId: input.sessionId,
    timestamp: input.timestamp,
    signal: input.signal,
    intentId: input.intentId,
    decision: input.decision,
    failClosedReason: input.failClosedReason,
    locale: input.locale,
    redactedUtterance: redacted.redactedUtterance,
    piiRedaction: {
      applied: true,
      categoriesRedacted: redacted.categoriesRedacted,
    },
  });
}
