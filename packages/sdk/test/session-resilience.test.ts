import { afterEach, describe, expect, it } from "vitest";
import type { VoiceBrowser } from "../src/index.ts";
import { createMockBrowser, spyExecute, waitForState } from "./helpers.ts";

describe("@talonlabs/sdk session resilience", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("keeps pendingConfirmationId aligned with runtime confirmation state", async () => {
    browser = await createMockBrowser({ sessionId: "sess_pending_id" });
    expect(browser.getPendingConfirmationId()).toBeNull();
    expect(browser.getSessionState().pendingConfirmationId).toBeNull();

    const idle = await browser.speak("click Submit");
    expect(idle.pendingConfirmationId).toBeNull();
    expect(browser.getPendingConfirmationId()).toBeNull();

    const pending = await browser.speak("click Delete");
    expect(pending.state).toBe("awaiting_confirmation");
    expect(pending.pendingConfirmationId).toMatch(/^cfm_/);
    expect(browser.getPendingConfirmation()).not.toBeNull();
    expect(browser.getPendingConfirmationId()).toBe(pending.pendingConfirmationId);
    expect(browser.getSessionState().pendingConfirmationId).toBe(pending.pendingConfirmationId);

    const confirmed = await browser.confirm();
    expect(confirmed.state).toBe("completed");
    expect(confirmed.pendingConfirmationId).toBeNull();
    expect(browser.getPendingConfirmation()).toBeNull();
    expect(browser.getPendingConfirmationId()).toBeNull();
    expect(browser.getSessionState().pendingConfirmationId).toBeNull();

    const again = await browser.speak("click Checkout");
    expect(again.pendingConfirmationId).toMatch(/^cfm_/);
    const canceled = await browser.cancel();
    expect(canceled.state).toBe("canceled");
    expect(canceled.pendingConfirmationId).toBeNull();
    expect(browser.getPendingConfirmationId()).toBeNull();
    expect(browser.getSessionState().pendingConfirmationId).toBeNull();
  });

  it("clears pendingConfirmationId when a confirmation is aborted", async () => {
    browser = await createMockBrowser({ sessionId: "sess_abort_confirm" });
    const pending = await browser.speak("click Delete");
    expect(pending.pendingConfirmationId).toMatch(/^cfm_/);

    await browser.abort();
    expect(browser.getState()).toBe("canceled");
    expect(browser.getPendingConfirmation()).toBeNull();
    expect(browser.getPendingConfirmationId()).toBeNull();
    expect(browser.getSessionState().pendingConfirmationId).toBeNull();

    const recovered = await browser.speak("click Submit");
    expect(recovered.state).toBe("completed");
    expect(recovered.result?.success).toBe(true);
  });

  it("handles rapid sequential turns without leaking confirmation state", async () => {
    browser = await createMockBrowser({ sessionId: "sess_rapid" });
    const first = await browser.speak("type hello into Email");
    const second = await browser.speak("click Submit");
    const third = await browser.speak("scroll down");
    const fourth = await browser.speak("fill Query with look at this");

    expect([first.state, second.state, third.state, fourth.state]).toEqual([
      "completed",
      "completed",
      "completed",
      "completed",
    ]);
    expect(fourth.intent?.parameters.text).toBe("look at this");
    expect(browser.getSessionState().turnCount).toBe(4);
    expect(browser.getPendingConfirmationId()).toBeNull();
  });

  it("recovers after mid-turn AbortSignal barge-in", async () => {
    browser = await createMockBrowser({ executeDelayMs: 250, sessionId: "sess_signal_recover" });
    const controller = new AbortController();
    const pending = browser.speak("click Submit", { signal: controller.signal });
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    controller.abort();
    const aborted = await pending;
    expect(aborted.state).toBe("canceled");
    expect(aborted.result?.success).not.toBe(true);
    expect(browser.getPendingConfirmationId()).toBeNull();

    const recovered = await browser.speak("click Submit");
    expect(recovered.state).toBe("completed");
    expect(recovered.result?.success).toBe(true);
  });

  it("recovers after abort() barge-in and keeps later turns executable", async () => {
    browser = await createMockBrowser({ executeDelayMs: 250, sessionId: "sess_abort_recover" });
    const calls = spyExecute(browser.adapter);
    const pending = browser.speak("click Submit");
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    await browser.abort();
    const aborted = await pending;
    expect(aborted.state).toBe("canceled");
    expect(browser.getPendingConfirmationId()).toBeNull();

    const recovered = await browser.speak("type hello into Email");
    expect(recovered.state).toBe("completed");
    expect(calls.length).toBeGreaterThanOrEqual(1);
  });

  it("treats close() as idempotent", async () => {
    browser = await createMockBrowser({ sessionId: "sess_close_twice" });
    await browser.speak("click Submit");
    await browser.close();
    await expect(browser.close()).resolves.toBeUndefined();
    await expect(browser.close()).resolves.toBeUndefined();
    await expect(browser.speak("click Submit")).rejects.toMatchObject({ code: "CLOSED" });
    expect(browser.getPendingConfirmationId()).toBeNull();
  });
});
