import { afterEach, describe, expect, it } from "vitest";
import type { VoiceBrowser } from "../src/index.ts";
import { createMockBrowser, spyExecute, waitForState } from "./helpers.ts";

describe("@talonlabs/sdk barge-in cancellation", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("aborts an in-flight turn through abort()", async () => {
    browser = await createMockBrowser({ executeDelayMs: 300 });
    const calls = spyExecute(browser.adapter);
    const pending = browser.speak("click Submit");
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    await browser.abort();
    const outcome = await pending;
    expect(outcome.state).toBe("canceled");
    expect(outcome.result?.aborted).toBe(true);
    expect(outcome.result?.success).not.toBe(true);
    if (browser.getState() === "canceled") {
      expect(calls.length).toBeLessThanOrEqual(1);
    }
  });

  it("aborts an in-flight turn through AbortSignal", async () => {
    browser = await createMockBrowser({ executeDelayMs: 300 });
    const controller = new AbortController();
    const pending = browser.speak("click Submit", { signal: controller.signal });
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    controller.abort();
    const outcome = await pending;
    expect(outcome.state).toBe("canceled");
    expect(outcome.result?.success).not.toBe(true);
  });

  it("closes cleanly after abort and rejects later speech", async () => {
    browser = await createMockBrowser({ executeDelayMs: 200 });
    const pending = browser.speak("click Submit");
    await waitForState(browser, ["executing", "matching", "normalizing"]);
    await browser.abort();
    await pending;
    await browser.close();
    await expect(browser.speak("click Submit")).rejects.toMatchObject({ code: "CLOSED" });
  });
});
