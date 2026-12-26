import { describe, expect, it, vi } from "vitest";
import { parseActionResult } from "@talonlabs/protocol";
import { CONFORMANCE_FINGERPRINTS } from "@talonlabs/adapter-spi";
import { VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  executeEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("VoiceBrowserRuntime execute path", () => {
  it("runs the full pipeline and executes a high-confidence click", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: feedback,
    });

    expect(runtime.getState()).toBe("idle");

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("completed");
    expect(runtime.getState()).toBe("completed");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy.mock.calls[0]?.[0]).toEqual({
      type: "click",
      fingerprint: CONFORMANCE_FINGERPRINTS.submit,
    });
    expect(outcome.result).not.toBeNull();
    expect(parseActionResult(outcome.result).success).toBe(true);
    expect(outcome.result?.latency.totalMs).toBeGreaterThanOrEqual(
      (outcome.result?.latency.captureMs ?? 0) +
        (outcome.result?.latency.matchMs ?? 0) +
        (outcome.result?.latency.executeMs ?? 0) +
        (outcome.result?.latency.feedbackMs ?? 0),
    );
    expect(feedback.events.some((event) => event.type === "completed")).toBe(true);
  });

  it("maps type intents onto adapter type actions", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const intent = clickSubmitIntent({
      action: "type",
      target: {
        raw: "Email",
        normalized: "Email",
        locale: "en",
        roleHint: "textbox",
        nameHint: "Email",
        crossLingual: false,
      },
      parameters: { text: "user@example.test" },
    });
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(intent),
      elementMatcher: createMatcher(
        executeEnvelope({
          selectedCandidate: {
            schemaVersion: "1.0.0",
            elementId: "el_email",
            fingerprint: CONFORMANCE_FINGERPRINTS.email,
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
    });

    const outcome = await runtime.handleVoiceInput(
      validVoiceInput({ raw: "type into Email", normalized: "type Email" }),
    );

    expect(outcome.state).toBe("completed");
    expect(executeSpy.mock.calls[0]?.[0]).toEqual({
      type: "type",
      fingerprint: CONFORMANCE_FINGERPRINTS.email,
      text: "user@example.test",
    });
  });

  it("fails closed when the matcher returns an execute envelope that violates protocol invariants", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher({
        ...executeEnvelope(),
        failClosedReason: "LOW_CONFIDENCE",
      }),
      feedbackSink: new RecordingFeedbackSink(),
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(outcome.result?.success).toBe(false);
    expect(outcome.result?.errorCode).toBe("REJECTED_BY_POLICY");
  });
});
