import { describe, expect, it, vi } from "vitest";
import { SCHEMA_VERSION, type ConfidenceEnvelope } from "@talonlabs/protocol";
import { VoiceBrowserRuntime, applyFinalDecisionPolicy } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  executeEnvelope,
  rejectEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("final decision policy", () => {
  it("preserves a gated execute decision when the policy returns the same envelope", () => {
    const intent = clickSubmitIntent();
    const envelope = executeEnvelope();
    const snapshot = {
      schemaVersion: "1.0.0" as const,
      snapshotId: envelope.snapshotId,
      sessionId: intent.sessionId,
      url: "https://example.test/conformance",
      title: "Conformance Fixture",
      capturedAt: "2026-12-24T12:00:00.000Z",
      viewport: { width: 1280, height: 720 },
      elements: [],
    };
    const next = applyFinalDecisionPolicy(() => envelope, {
      intent,
      snapshot,
      envelope,
    });
    expect(next.decision).toBe("execute");
  });

  it("fails closed when the policy tries to loosen a rejection", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(rejectEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
      finalDecisionPolicy: ({ envelope }) => ({
        ...envelope,
        decision: "execute",
        failClosedReason: null,
        selectedCandidate: executeEnvelope().selectedCandidate,
        calibratedScore: 0.99,
      }),
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("rejected");
    expect(outcome.envelope?.decision).toBe("reject");
    expect(outcome.envelope?.failClosedReason).toBe("SAFETY_POLICY_BLOCK");
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it("fails closed when the policy throws", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
      finalDecisionPolicy: () => {
        throw new Error("policy exploded");
      },
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.envelope?.failClosedReason).toBe("SAFETY_POLICY_BLOCK");
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it("allows a policy to tighten execute to confirm", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
      timeouts: { confirmMs: 5_000 },
      finalDecisionPolicy: ({ envelope }) =>
        ({
          ...envelope,
          decision: "confirm",
          failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
          policyNotes: [...envelope.policyNotes, "agent policy requires confirmation"],
        }) satisfies ConfidenceEnvelope,
    });

    const pending = await runtime.handleVoiceInput(validVoiceInput());
    expect(pending.state).toBe("awaiting_confirmation");
    expect(executeSpy).not.toHaveBeenCalled();
    await runtime.decline();
  });

  it("preserves typed values when preserveTypedValues is true", async () => {
    const adapter = await connectedMockAdapter({
      page: {
        url: "https://example.test/search",
        title: "Search",
        viewport: { width: 1280, height: 720 },
        scrollX: 0,
        scrollY: 0,
        elements: [
          {
            elementId: "el_search",
            fingerprint: "fp_search",
            role: "textbox",
            accessibleName: "Search",
            text: "",
            tagName: "input",
            attributes: { id: "search", type: "search", placeholder: "AB-1234" },
            boundingBox: { x: 24, y: 24, width: 240, height: 32 },
            visible: true,
            enabled: true,
            focused: false,
            value: "",
          },
        ],
      },
    });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(
        clickSubmitIntent({
          action: "type",
          target: {
            raw: "Search",
            normalized: "Search",
            locale: "en",
            roleHint: "textbox",
            nameHint: "Search",
            crossLingual: false,
          },
          parameters: { text: "AB 1234" },
        }),
      ),
      elementMatcher: createMatcher(
        executeEnvelope({
          selectedCandidate: {
            schemaVersion: SCHEMA_VERSION,
            elementId: "el_search",
            fingerprint: "fp_search",
            score: 0.96,
            rank: 1,
            reasons: ["accessible name exact match"],
            crossLingual: {
              queryLocale: "en",
              elementLocale: "en",
              strategy: "exact",
              queryText: "Search",
              matchedText: "Search",
            },
          },
        }),
      ),
      feedbackSink: new RecordingFeedbackSink(),
      preserveTypedValues: true,
    });

    const outcome = await runtime.handleVoiceInput(
      validVoiceInput({ raw: "type AB 1234 into Search", normalized: "type AB 1234 into Search" }),
    );

    expect(outcome.state).toBe("completed");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy.mock.calls[0]?.[0]).toEqual({
      type: "type",
      fingerprint: "fp_search",
      text: "AB 1234",
    });
  });
});
