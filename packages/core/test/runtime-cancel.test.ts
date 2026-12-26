import { describe, expect, it, vi } from "vitest";
import { VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  delay,
  executeEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("VoiceBrowserRuntime barge-in cancellation", () => {
  it("aborts in-flight matching and transitions to canceled", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(async (_intent, snapshotId, context) => {
        await delay(250, context.signal);
        return { ...executeEnvelope(), snapshotId };
      }),
      feedbackSink: feedback,
    });

    const pending = runtime.handleVoiceInput(validVoiceInput());
    await vi.waitFor(() => {
      expect(runtime.getState()).toBe("matching");
    });
    await runtime.cancel("explicit_cancel");
    const outcome = await pending;

    expect(outcome.state).toBe("canceled");
    expect(runtime.getState()).toBe("canceled");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(outcome.result?.aborted).toBe(true);
    expect(outcome.result?.errorCode).toBe("ABORTED");
    expect(feedback.events.some((event) => event.type === "canceled")).toBe(true);
  });

  it("aborts in-flight execution when barge-in cancel is requested", async () => {
    const adapter = await connectedMockAdapter({ executeDelayMs: 250 });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
    });

    const pending = runtime.handleVoiceInput(validVoiceInput());
    await vi.waitFor(() => {
      expect(runtime.getState()).toBe("executing");
    });
    await runtime.cancel("user_speech");
    const outcome = await pending;

    expect(outcome.state).toBe("canceled");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(executeSpy.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(outcome.result?.errorCode).toBe("ABORTED");
  });

  it("treats an incoming barge-in VoiceInput as cancellation of the current turn", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(async (_input, context) => {
        await delay(250, context.signal);
        return clickSubmitIntent();
      }),
      elementMatcher: createMatcher(executeEnvelope()),
      feedbackSink: new RecordingFeedbackSink(),
    });

    const pending = runtime.handleVoiceInput(validVoiceInput());
    await vi.waitFor(() => {
      expect(runtime.getState()).toBe("normalizing");
    });

    const bargeIn = await runtime.handleVoiceInput(
      validVoiceInput({
        utteranceId: "utt_barge",
        kind: "streaming",
        bargeIn: { active: true, reason: "user_speech" },
      }),
    );
    const original = await pending;

    expect(original.state).toBe("canceled");
    expect(bargeIn.state).toBe("canceled");
    expect(executeSpy).not.toHaveBeenCalled();
  });
});
