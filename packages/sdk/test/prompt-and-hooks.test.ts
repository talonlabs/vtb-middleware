import { afterEach, describe, expect, it } from "vitest";
import type { FeedbackSink } from "@talonlabs/core";
import { createVoiceBrowser, type VoiceBrowser } from "../src/index.ts";
import {
  MIXED_CLICK_DELETE,
  ZH_CLICK_DELETE,
  createMockBrowser,
  spyExecute,
} from "./helpers.ts";

describe("@talonlabs/sdk prompt, sink, and hook regressions", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("asks for high-risk Delete confirmation instead of a Delete/Save ambiguity", async () => {
    browser = await createMockBrowser();
    const calls = spyExecute(browser.adapter);
    const pending = await browser.speak("click Delete");

    expect(pending.state).toBe("awaiting_confirmation");
    expect(pending.envelope?.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(pending.spoken?.toLowerCase()).toContain("high-risk");
    expect(pending.spoken).toContain("Delete");
    expect(pending.spoken?.toLowerCase()).not.toContain("two possible matches");
    expect(pending.spoken).not.toContain("Save");
    expect(pending.pendingConfirmationId).toMatch(/^cfm_/);
    expect(browser.getPendingConfirmationId()).toBe(pending.pendingConfirmationId);
    expect(browser.getSessionState().pendingConfirmationId).toBe(pending.pendingConfirmationId);
    expect(calls).toHaveLength(0);
  });

  it("keeps spoken Chinese confirmation prompts free of English fragments", async () => {
    browser = await createMockBrowser();
    const pending = await browser.speak(ZH_CLICK_DELETE);
    expect(pending.intent?.language.locale).toBe("zh");
    expect(pending.spoken).toContain("Delete");
    expect(pending.spoken).not.toContain("Save");
    expect(pending.spoken?.toLowerCase()).not.toContain("yes");
    expect(pending.spoken?.toLowerCase()).not.toContain(" or ");
    expect(pending.spoken?.toLowerCase()).not.toContain("confirm");
    expect(pending.spoken?.toLowerCase()).not.toContain("cancel");
  });

  it("keeps mixed-locale confirmation prompts in Chinese", async () => {
    browser = await createMockBrowser();
    const pending = await browser.speak(MIXED_CLICK_DELETE);
    expect(pending.intent?.language.locale).toBe("mixed");
    expect(pending.spoken).toContain("Delete");
    expect(pending.spoken).not.toContain("Save");
    expect(pending.spoken?.toLowerCase()).not.toContain("yes");
    expect(pending.spoken?.toLowerCase()).not.toContain("two possible matches");
    expect(pending.spoken).not.toContain(" or ");
  });

  it("preserves spoken feedback when a custom feedbackSink is supplied", async () => {
    const events: string[] = [];
    const customSink: FeedbackSink = {
      async emit(event) {
        events.push(event.type);
      },
    };
    browser = await createVoiceBrowser({
      sessionId: "sess_custom_sink",
      feedbackSink: customSink,
    });

    const outcome = await browser.speak("click Submit");
    expect(outcome.state).toBe("completed");
    expect(outcome.spoken?.length).toBeGreaterThan(0);
    expect(outcome.feedback?.spoken).toBe(outcome.spoken);
    expect(events.length).toBeGreaterThan(0);
  });

  it("invokes observability hooks and telemetry callbacks", async () => {
    const feedback: string[] = [];
    const speech: string[] = [];
    const states: string[] = [];
    const telemetry: string[] = [];
    browser = await createVoiceBrowser({
      sessionId: "sess_hooks",
      onFeedback: (item) => {
        feedback.push(item.spoken);
      },
      onSpeech: (spoken) => {
        speech.push(spoken);
      },
      onStateChange: (state) => {
        states.push(state);
      },
      onTelemetry: (event) => {
        telemetry.push(event.signal);
      },
    });

    const outcome = await browser.speak("click Submit");
    expect(outcome.state).toBe("completed");
    expect(feedback.length).toBeGreaterThan(0);
    expect(speech).toEqual(feedback);
    expect(states).toContain("completed");
    expect(telemetry).toContain("execute");
  });
});
