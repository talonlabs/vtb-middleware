import {
  findForbiddenPiiInPayload,
  parseTelemetryEvent,
  type TelemetryEvent,
} from "@talonlabs/protocol";
import { buildTelemetryEvent, redactUtterance } from "@talonlabs/core";

export class SessionTelemetryStore {
  private readonly events: TelemetryEvent[] = [];

  appendValidated(eventInput: TelemetryEvent): TelemetryEvent {
    const event = parseTelemetryEvent(eventInput);
    this.events.push(event);
    return event;
  }

  list(sessionId?: string): TelemetryEvent[] {
    if (!sessionId) {
      return [...this.events];
    }
    return this.events.filter((event) => event.sessionId === sessionId);
  }
}

export function redactCredentialEntry(utterance: string): string {
  return utterance
    .replace(
      /\b(?:type|enter|fill)\s+\S+\s+into\s+(?:the\s+)?password\b/gi,
      "type [redacted-password] into Password",
    )
    .replace(
      /\u5728\s*\u5bc6\u7801\s*(?:\u6846\u91cc|\u91cc|\u6846)?\u8f93\u5165\s*\S+/g,
      "type [redacted-password] into Password",
    );
}

export function toRedactedTelemetryEvent(event: TelemetryEvent, utterance: string): TelemetryEvent {
  const redactedUtterance = redactUtterance(redactCredentialEntry(utterance)).redactedUtterance;
  const rebuilt = buildTelemetryEvent({
    eventId: event.eventId,
    sessionId: event.sessionId,
    timestamp: event.timestamp,
    signal: event.signal,
    intentId: event.intentId,
    decision: event.decision,
    failClosedReason: event.failClosedReason,
    locale: event.locale,
    utterance: redactedUtterance,
  });
  if (findForbiddenPiiInPayload(rebuilt).length > 0) {
    throw new Error("PII leak detected in telemetry sink.");
  }
  return rebuilt;
}
