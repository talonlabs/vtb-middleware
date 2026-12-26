import { describe, expect, it, vi } from "vitest";
import { VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  rejectEnvelope,
  submitCandidate,
  validVoiceInput,
} from "./helpers.ts";

describe("VoiceBrowserRuntime fail-closed rejection", () => {
  it("rejects low-confidence matches without calling executeAction", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent()),
      elementMatcher: createMatcher(rejectEnvelope()),
      feedbackSink: feedback,
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(outcome.result?.success).toBe(false);
    expect(outcome.result?.errorCode).toBe("REJECTED_BY_POLICY");
    const rejected = feedback.events.find((event) => event.type === "rejected");
    expect(rejected).toBeDefined();
    if (rejected?.type === "rejected") {
      expect(rejected.reason).toBe("LOW_CONFIDENCE");
    }
  });

  it("rejects ambiguous duplicate-name matches without executing", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const feedback = new RecordingFeedbackSink();
    const header = submitCandidate({
      elementId: "el_save_header",
      fingerprint: "fp_save_header",
      score: 0.91,
      rank: 1,
    });
    const footer = submitCandidate({
      elementId: "el_save_footer",
      fingerprint: "fp_save_footer",
      score: 0.9,
      rank: 2,
    });
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(
        clickSubmitIntent({
          target: {
            raw: "Save",
            normalized: "Save",
            locale: "en",
            roleHint: "button",
            nameHint: "Save",
            crossLingual: false,
          },
        }),
      ),
      elementMatcher: createMatcher(
        rejectEnvelope({
          calibratedScore: 0.91,
          failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
          selectedCandidate: null,
          candidates: [header, footer],
        }),
      ),
      feedbackSink: feedback,
    });

    const outcome = await runtime.handleVoiceInput(
      validVoiceInput({ raw: "click Save", normalized: "click Save" }),
    );

    expect(outcome.state).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    const rejected = feedback.events.find((event) => event.type === "rejected");
    expect(rejected?.type === "rejected" && rejected.reason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });

  it("rejects unsupported adapter actions without executing", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const runtime = new VoiceBrowserRuntime({
      adapter,
      intentNormalizer: createNormalizer(clickSubmitIntent({ action: "hover" })),
      elementMatcher: createMatcher(rejectEnvelope({ failClosedReason: "UNSUPPORTED_ACTION" })),
      feedbackSink: new RecordingFeedbackSink(),
    });

    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
  });
});
