import { afterEach, describe, expect, it } from "vitest";
import type { VoiceBrowser } from "../src/index.ts";
import { ZH_CANCEL, ZH_CLICK_DELETE, ZH_CONFIRM, createMockBrowser, spyExecute } from "./helpers.ts";

describe("@talonlabs/sdk high-risk confirmation", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("pauses Delete until confirm() and never executes beforehand", async () => {
    browser = await createMockBrowser();
    const calls = spyExecute(browser.adapter);
    const pending = await browser.speak("click Delete");
    expect(pending.state).toBe("awaiting_confirmation");
    expect(pending.confirmationRequired).toBe(true);
    expect(calls).toHaveLength(0);
    expect(browser.getPendingConfirmation()).not.toBeNull();

    const confirmed = await browser.confirm();
    expect(confirmed.state).toBe("completed");
    expect(calls).toHaveLength(1);
    expect(confirmed.result?.success).toBe(true);
  });

  it("cancels Delete without executing when cancel() is called", async () => {
    browser = await createMockBrowser();
    const calls = spyExecute(browser.adapter);
    await browser.speak("click Delete");
    expect(calls).toHaveLength(0);

    const canceled = await browser.cancel();
    expect(canceled.state).toBe("canceled");
    expect(calls).toHaveLength(0);
  });

  it("accepts spoken English confirmation and cancellation", async () => {
    browser = await createMockBrowser();
    const calls = spyExecute(browser.adapter);
    await browser.speak("click Delete");
    const confirmed = await browser.speak("yes");
    expect(confirmed.state).toBe("completed");
    expect(calls).toHaveLength(1);

    await browser.speak("click Checkout");
    const canceled = await browser.speak("cancel");
    expect(canceled.state).toBe("canceled");
    expect(calls).toHaveLength(1);
  });

  it("accepts spoken Chinese confirmation and cancellation", async () => {
    browser = await createMockBrowser();
    const calls = spyExecute(browser.adapter);
    const pending = await browser.speak(ZH_CLICK_DELETE);
    expect(pending.state).toBe("awaiting_confirmation");
    expect(calls).toHaveLength(0);

    const confirmed = await browser.speak(ZH_CONFIRM);
    expect(confirmed.state).toBe("completed");
    expect(calls).toHaveLength(1);

    await browser.speak(ZH_CLICK_DELETE);
    const canceled = await browser.speak(ZH_CANCEL);
    expect(canceled.state).toBe("canceled");
    expect(calls).toHaveLength(1);
  });
});
