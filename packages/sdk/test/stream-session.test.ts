import { afterEach, describe, expect, it } from "vitest";
import type { VoiceBrowser, VoiceStreamSession } from "../src/index.ts";
import {
  MIXED_CLICK_SUBMIT,
  ZH_CANCEL,
  ZH_CLICK_DELETE,
  ZH_CLICK_SUBMIT,
  ZH_CONFIRM,
  createMockBrowser,
  spyExecute,
  waitForState,
} from "./helpers.ts";

const ZH_PARTIAL_CLICK = "\u70b9\u51fb";
const MIXED_PARTIAL_CLICK = "\u70b9\u4e00\u4e0b";

describe("@talonlabs/sdk streaming partial ASR and barge-in", () => {
  let browser: VoiceBrowser | undefined;
  let stream: VoiceStreamSession | undefined;

  afterEach(async () => {
    if (stream) {
      await stream.close();
      stream = undefined;
    }
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("runs a partial -> partial -> final lifecycle in English without executing partials", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_en" });
    const calls = spyExecute(browser.adapter);
    const partials: string[] = [];
    stream = browser.createStream({
      onPartial: (event) => {
        partials.push(event.text);
      },
    });

    const first = await stream.pushPartial("click");
    expect(first.text).toBe("click");
    expect(first.locale).toBe("en");
    expect(calls).toHaveLength(0);

    const second = await stream.pushPartial("click Submit");
    expect(second.text).toBe("click Submit");
    expect(partials).toEqual(["click", "click Submit"]);
    expect(calls).toHaveLength(0);
    expect(browser.getSessionState().turnCount).toBe(0);

    const final = await stream.pushFinal("click Submit");
    expect(final.state).toBe("completed");
    expect(final.result?.success).toBe(true);
    expect(final.superseded).not.toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("runs a partial -> partial -> final lifecycle in Chinese", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_zh" });
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream();

    await stream.pushPartial(ZH_PARTIAL_CLICK);
    await stream.pushPartial(ZH_CLICK_SUBMIT);
    expect(calls).toHaveLength(0);

    const final = await stream.pushFinal(ZH_CLICK_SUBMIT);
    expect(final.state).toBe("completed");
    expect(final.intent?.language.locale).toBe("zh");
    expect(final.result?.success).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("runs a partial -> partial -> final lifecycle for a code-switched command", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_mixed" });
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream();

    await stream.pushPartial(MIXED_PARTIAL_CLICK);
    await stream.pushPartial(MIXED_CLICK_SUBMIT);
    expect(calls).toHaveLength(0);

    const final = await stream.pushFinal(MIXED_CLICK_SUBMIT);
    expect(final.state).toBe("completed");
    expect(final.intent?.language.locale).toBe("mixed");
    expect(final.intent?.language.codeSwitching).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("never executes browser actions on unstable partials, including high-risk delete text", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_partial_safe" });
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream();

    await stream.pushPartial("delete");
    await stream.pushPartial("delete...");
    await stream.pushPartial("click Delete");
    await stream.pushPartial("click Submit");
    expect(calls).toHaveLength(0);
    expect(browser.getState()).not.toBe("executing");
    expect(browser.getPendingConfirmation()).toBeNull();
    expect(browser.getSessionState().turnCount).toBe(0);
  });

  it("prefetches snapshot state on partials without mutating the page", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_prefetch" });
    let captures = 0;
    const original = browser.adapter.captureSnapshot.bind(browser.adapter);
    browser.adapter.captureSnapshot = async (options) => {
      captures += 1;
      return original(options);
    };
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream({ prefetchSnapshots: true });

    const partial = await stream.pushPartial("click Submit");
    expect(partial.snapshotWarmed).toBe(true);
    expect(captures).toBeGreaterThan(0);
    expect(calls).toHaveLength(0);
  });

  it("barges in mid-flight, cancels TTS, and completes the superseding turn", async () => {
    browser = await createMockBrowser({ executeDelayMs: 280, sessionId: "sess_stream_barge" });
    const calls = spyExecute(browser.adapter);
    const bargeIns: string[] = [];
    let speechCanceled = 0;
    const completed: string[] = [];
    stream = browser.createStream({
      cancelSpeech: () => {
        speechCanceled += 1;
      },
      onBargeIn: (event) => {
        bargeIns.push(event.reason);
      },
      onTurnComplete: (result) => {
        completed.push(result.utterance);
      },
    });

    const first = stream.pushFinal("click Submit");
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    const second = await stream.pushFinal("type hello into Email");
    const superseded = await first;

    expect(bargeIns.length).toBeGreaterThan(0);
    expect(speechCanceled).toBeGreaterThan(0);
    expect(superseded.superseded).toBe(true);
    expect(superseded.result?.success).not.toBe(true);
    expect(second.state).toBe("completed");
    expect(second.result?.success).toBe(true);
    expect(second.superseded).not.toBe(true);
    expect(completed).toContain("type hello into Email");
    expect(calls.some((action) => (action as { type?: string }).type === "type")).toBe(true);
  });

  it("cancels active feedback speech when a new partial arrives", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_tts" });
    let speechCanceled = 0;
    const bargeIns: string[] = [];
    stream = browser.createStream({
      cancelSpeech: () => {
        speechCanceled += 1;
      },
      onBargeIn: (event) => {
        bargeIns.push(event.reason);
      },
    });

    const spoken = await stream.pushFinal("click Submit");
    expect(spoken.state).toBe("completed");
    expect(spoken.spoken?.length).toBeGreaterThan(0);

    await stream.pushPartial("type");
    expect(bargeIns).toContain("user_speech");
    expect(speechCanceled).toBeGreaterThan(0);
    expect(browser.adapter).toBeDefined();
  });

  it("supports explicit interrupt() during an active turn", async () => {
    browser = await createMockBrowser({ executeDelayMs: 250, sessionId: "sess_stream_interrupt" });
    const bargeIns: string[] = [];
    stream = browser.createStream({
      onBargeIn: (event) => {
        bargeIns.push(event.reason);
      },
    });

    const pending = stream.pushFinal("click Submit");
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    await stream.interrupt();
    const outcome = await pending;
    expect(outcome.state).toBe("canceled");
    expect(outcome.result?.success).not.toBe(true);
    expect(bargeIns).toContain("explicit_cancel");
  });

  it("confirms and cancels high-risk Delete over streaming finals", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_confirm" });
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream();

    await stream.pushPartial("click Del");
    await stream.pushPartial("click Delete");
    expect(calls).toHaveLength(0);

    const pending = await stream.pushFinal("click Delete");
    expect(pending.state).toBe("awaiting_confirmation");
    expect(pending.confirmationRequired).toBe(true);
    expect(calls).toHaveLength(0);

    const canceled = await stream.pushFinal("cancel");
    expect(canceled.state).toBe("canceled");
    expect(calls).toHaveLength(0);

    const pendingAgain = await stream.pushFinal("click Delete");
    expect(pendingAgain.state).toBe("awaiting_confirmation");
    expect(calls).toHaveLength(0);

    const confirmed = await stream.pushFinal("yes");
    expect(confirmed.state).toBe("completed");
    expect(confirmed.result?.success).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("confirms and cancels high-risk Delete with Chinese streaming finals", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_confirm_zh" });
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream();

    const pending = await stream.pushFinal(ZH_CLICK_DELETE);
    expect(pending.state).toBe("awaiting_confirmation");
    expect(calls).toHaveLength(0);

    const canceled = await stream.pushFinal(ZH_CANCEL);
    expect(canceled.state).toBe("canceled");
    expect(calls).toHaveLength(0);

    await stream.pushFinal(ZH_CLICK_DELETE);
    const confirmed = await stream.pushFinal(ZH_CONFIRM);
    expect(confirmed.state).toBe("completed");
    expect(calls).toHaveLength(1);
  });

  it("treats stream close() as idempotent and rejects later pushes", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_close" });
    stream = browser.createStream();
    await stream.pushFinal("click Submit");
    await stream.close();
    await expect(stream.close()).resolves.toBeUndefined();
    await expect(stream.pushPartial("click Submit")).rejects.toMatchObject({ code: "CLOSED" });
    await expect(stream.pushFinal("click Submit")).rejects.toMatchObject({ code: "CLOSED" });
  });
});
