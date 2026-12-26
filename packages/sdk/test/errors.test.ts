import { describe, expect, it } from "vitest";
import { createVoiceBrowser, SdkError } from "../src/index.ts";
import { createMockBrowser } from "./helpers.ts";

describe("@talonlabs/sdk error handling", () => {
  it("rejects an invalid custom adapter", async () => {
    await expect(
      createVoiceBrowser({
        adapter: { connect() {} } as never,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ADAPTER" });
  });

  it("rejects empty utterances", async () => {
    const browser = await createMockBrowser();
    try {
      await expect(browser.speak("   ")).rejects.toBeInstanceOf(SdkError);
      await expect(browser.speak("   ")).rejects.toMatchObject({ code: "INVALID_UTTERANCE" });
    } finally {
      await browser.close();
    }
  });

  it("fails closed on unknown commands without executing", async () => {
    const browser = await createMockBrowser();
    try {
      const outcome = await browser.speak("click unicorn");
      expect(outcome.state).toBe("rejected");
      expect(outcome.result?.success).toBe(false);
    } finally {
      await browser.close();
    }
  });

  it("throws when confirm() is called with nothing pending", async () => {
    const browser = await createMockBrowser();
    try {
      await expect(browser.confirm()).rejects.toMatchObject({ code: "CONFIRMATION_NOT_PENDING" });
    } finally {
      await browser.close();
    }
  });

  it("throws CLOSED after close()", async () => {
    const browser = await createMockBrowser();
    await browser.close();
    await expect(browser.speak("click Submit")).rejects.toMatchObject({ code: "CLOSED" });
    await expect(browser.confirm()).rejects.toMatchObject({ code: "CLOSED" });
  });
});
