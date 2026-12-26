import { describe, expect, it, vi } from "vitest";
import { VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  confirmEnvelope,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  executeEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("VoiceBrowserRuntime confirmation gate", () => {
  it("pauses on medium confidence, emits candidates, and executes after explicit confirmation", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(confirmEnvelope()),
      feedbackSink: feedback,
    });

    const pending = await runtime.handleVoiceInput(validVoiceInput());

    expect(pending.state).toBe("awaiting_confirmation");
    expect(runtime.getState()).toBe("awaiting_confirmation");
    expect(pending.confirmationRequired).toBe(true);
    expect(executeSpy).not.toHaveBeenCalled();
    const confirmation = feedback.events.find((event) => event.type === "confirmation_required");
    expect(confirmation).toBeDefined();
    if (confirmation?.type === "confirmation_required") {
      expect(confirmation.candidates.length).toBeGreaterThan(0);
      expect(confirmation.envelope.decision).toBe("confirm");
    }

    const accepted = await runtime.confirm();

    expect(accepted.state).toBe("completed");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(accepted.result?.success).toBe(true);
  });

  it("cancels without executing when the user declines confirmation", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(confirmEnvelope()),
      feedbackSink: feedback,
    });

    await runtime.handleVoiceInput(validVoiceInput());
    const declined = await runtime.decline();

    expect(declined.state).toBe("canceled");
    expect(runtime.getState()).toBe("canceled");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(declined.result?.success).toBe(false);
    expect(declined.result?.errorCode).toBe("ABORTED");
    expect(feedback.events.some((event) => event.type === "canceled")).toBe(true);
  });

  it("upgrades high-risk execute envelopes to the confirm path", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(
        clickSubmitIntent({
          safety: {
            riskLevel: "high",
            requiresConfirmation: true,
            reasons: ["destructive submit"],
          },
        }),
      ),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
    });

    const pending = await runtime.handleVoiceInput(validVoiceInput());

    expect(pending.state).toBe("awaiting_confirmation");
    expect(pending.envelope?.decision).toBe("confirm");
    expect(pending.envelope?.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(executeSpy).not.toHaveBeenCalled();
  });
});
