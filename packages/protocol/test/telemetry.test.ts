import { describe, expect, it } from "vitest";
import { parseTelemetryEvent, safeParseTelemetryEvent } from "../src/index.ts";
import { validTelemetryEvent } from "./fixtures/valid.ts";

describe("TelemetryEvent contract", () => {
  it("accepts a PII-redacted correction signal", () => {
    const parsed = parseTelemetryEvent(validTelemetryEvent());
    expect(parsed.signal).toBe("correction");
    expect(parsed.piiRedaction.applied).toBe(true);
  });

  it("accepts retry and cancel learning signals", () => {
    expect(parseTelemetryEvent({ ...validTelemetryEvent(), signal: "retry" }).signal).toBe("retry");
    expect(parseTelemetryEvent({ ...validTelemetryEvent(), signal: "cancel" }).signal).toBe("cancel");
  });

  it("rejects telemetry that still contains an email address", () => {
    const payload = {
      ...validTelemetryEvent(),
      redactedUtterance: "email me at user@example.com",
    };
    expect(safeParseTelemetryEvent(payload).success).toBe(false);
  });

  it("rejects telemetry that still contains a password assignment", () => {
    const payload = {
      ...validTelemetryEvent(),
      redactedUtterance: "password=hunter2",
    };
    expect(() => parseTelemetryEvent(payload)).toThrow(/PII/);
  });

  it("rejects telemetry that still contains a card number", () => {
    const payload = {
      ...validTelemetryEvent(),
      redactedUtterance: "card 4111111111111111",
    };
    expect(safeParseTelemetryEvent(payload).success).toBe(false);
  });

  it("rejects telemetry that still contains a phone number", () => {
    const payload = {
      ...validTelemetryEvent(),
      redactedUtterance: "call 415-555-0100",
    };
    expect(safeParseTelemetryEvent(payload).success).toBe(false);
  });

  it("rejects telemetry that still contains a token", () => {
    const payload = {
      ...validTelemetryEvent(),
      redactedUtterance: "token=abcd1234secret",
    };
    expect(safeParseTelemetryEvent(payload).success).toBe(false);
  });

  it("rejects events that did not apply PII redaction", () => {
    const payload = {
      ...validTelemetryEvent(),
      piiRedaction: { applied: false, categoriesRedacted: [] },
    };
    expect(safeParseTelemetryEvent(payload).success).toBe(false);
  });
});
