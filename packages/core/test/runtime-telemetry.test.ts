import { afterEach, describe, expect, it, vi } from "vitest";
import { parseTelemetryEvent } from "@talonlabs/protocol";
import { VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  RecordingTelemetrySink,
  clickSubmitIntent,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  executeEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("VoiceBrowserRuntime telemetry defaults", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("emits no telemetry when no sink is configured", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const adapter = await connectedMockAdapter();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("completed");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not call a telemetry sink unless telemetry is explicitly enabled", async () => {
    const adapter = await connectedMockAdapter();
    const telemetry = new RecordingTelemetrySink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
      telemetrySink: telemetry,
    });

    await runtime.handleVoiceInput(validVoiceInput());

    expect(telemetry.events).toHaveLength(0);
  });

  it("emits only PII-redacted TelemetryEvent objects when telemetry is enabled", async () => {
    const adapter = await connectedMockAdapter();
    const telemetry = new RecordingTelemetrySink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(
        clickSubmitIntent({
          action: "type",
          target: {
            raw: "Email",
            normalized: "Email",
            locale: "en",
            roleHint: "textbox",
            nameHint: "Email",
            crossLingual: false,
          },
          parameters: { text: "hello" },
          language: {
            locale: "en",
            detectedLanguages: ["en"],
            codeSwitching: false,
            rawText: "email me at user@example.com",
            normalizedText: "email me at user@example.com",
          },
        }),
      ),
      elementMatcher: createMatcher(
        executeEnvelope({
          selectedCandidate: {
            schemaVersion: "1.0.0",
            elementId: "el_email",
            fingerprint: "fp_email",
            score: 0.97,
            rank: 1,
            reasons: ["accessible name exact match"],
            crossLingual: {
              queryLocale: "en",
              elementLocale: "en",
              strategy: "exact",
              queryText: "Email",
              matchedText: "Email",
            },
          },
        }),
      ),
      feedbackSink: new RecordingFeedbackSink(),
      telemetrySink: telemetry,
      telemetryEnabled: true,
    });

    await runtime.handleVoiceInput(
      validVoiceInput({
        raw: "email me at user@example.com",
        normalized: "email me at user@example.com",
      }),
    );

    expect(telemetry.events.length).toBeGreaterThan(0);
    for (const event of telemetry.events) {
      const parsed = parseTelemetryEvent(event);
      expect(parsed.piiRedaction.applied).toBe(true);
      expect(parsed.redactedUtterance).not.toContain("user@example.com");
      expect(parsed.piiRedaction.categoriesRedacted).toContain("email");
    }
  });
});
