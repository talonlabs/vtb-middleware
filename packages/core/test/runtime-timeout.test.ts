import { describe, expect, it, vi } from "vitest";
import { VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  confirmEnvelope,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  delay,
  executeEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("VoiceBrowserRuntime timeouts", () => {
  it("reports a match timeout as a structured error and never executes", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(async (_intent, snapshotId, context) => {
        await delay(200, context.signal);
        return { ...executeEnvelope(), snapshotId };
      }),
      feedbackSink: feedback,
      timeouts: { matchMs: 30 },
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("errored");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(outcome.result?.success).toBe(false);
    expect(outcome.result?.errorCode).toBe("TIMEOUT");
    expect(feedback.events.some((event) => event.type === "errored")).toBe(true);
  });

  it("cancels a pending confirmation when the confirm timeout elapses", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(confirmEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
      timeouts: { confirmMs: 40 },
    });

    const pending = await runtime.handleVoiceInput(validVoiceInput());
    expect(pending.state).toBe("awaiting_confirmation");

    await vi.waitFor(() => {
      expect(runtime.getState()).toBe("canceled");
    });
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it("reports a normalize timeout without capturing a snapshot", async () => {
    const adapter = await connectedMockAdapter();
    const captureSpy = vi.spyOn(adapter, "captureSnapshot");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(async (_input, context) => {
        await delay(200, context.signal);
        return clickSubmitIntent();
      }),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
      timeouts: { normalizeMs: 30 },
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("errored");
    expect(outcome.result?.errorCode).toBe("TIMEOUT");
    expect(captureSpy).not.toHaveBeenCalled();
  });
});
