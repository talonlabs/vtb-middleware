import { afterEach, describe, expect, it } from "vitest";
import type { VoiceBrowser } from "../src/index.ts";
import {
  MIXED_CLICK_SUBMIT,
  MIXED_TYPE_EMAIL,
  ZH_CLICK_SUBMIT,
  ZH_REPAIR_SECOND,
  createMockBrowser,
} from "./helpers.ts";

describe("@talonlabs/sdk bilingual commands", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("executes an English click on Submit", async () => {
    browser = await createMockBrowser();
    const outcome = await browser.speak("click Submit");
    expect(outcome.state).toBe("completed");
    expect(outcome.intent?.language.locale).toBe("en");
    expect(outcome.result?.success).toBe(true);
    expect(outcome.spoken?.length).toBeGreaterThan(0);
  });

  it("executes a Chinese click on Submit", async () => {
    browser = await createMockBrowser();
    const outcome = await browser.speak(ZH_CLICK_SUBMIT);
    expect(outcome.state).toBe("completed");
    expect(outcome.intent?.language.locale).toBe("zh");
    expect(outcome.result?.success).toBe(true);
  });

  it("executes a code-switched click on Submit", async () => {
    browser = await createMockBrowser();
    const outcome = await browser.speak(MIXED_CLICK_SUBMIT);
    expect(outcome.state).toBe("completed");
    expect(outcome.intent?.language.locale).toBe("mixed");
    expect(outcome.intent?.language.codeSwitching).toBe(true);
    expect(outcome.result?.success).toBe(true);
  });

  it("types into Email from English and mixed utterances", async () => {
    browser = await createMockBrowser();
    const english = await browser.speak("type hello into Email");
    expect(english.state).toBe("completed");
    const mixed = await browser.speak(MIXED_TYPE_EMAIL);
    expect(mixed.state).toBe("completed");
    expect(mixed.intent?.action).toBe("type");
  });

  it("repairs an ambiguous Save click with a follow-up ordinal", async () => {
    browser = await createMockBrowser();
    const rejected = await browser.speak("click Save");
    expect(rejected.state).toBe("rejected");
    expect(rejected.envelope?.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");

    const repaired = await browser.speak("no, the second one");
    expect(repaired.state).toBe("completed");
    expect(repaired.intent?.target?.ordinal).toBe(2);
    expect(repaired.result?.success).toBe(true);
  });

  it("repairs an ambiguous Save click with a Chinese ordinal follow-up", async () => {
    browser = await createMockBrowser();
    await browser.speak("click Save");
    const repaired = await browser.speak(ZH_REPAIR_SECOND);
    expect(repaired.state).toBe("completed");
    expect(repaired.intent?.target?.ordinal).toBe(2);
  });

  it("keeps session state across multi-turn form fill and submit", async () => {
    browser = await createMockBrowser({ sessionId: "sess_multi" });
    await browser.speak("type hello into Email");
    await browser.speak("click Submit");
    const session = browser.getSessionState();
    expect(session.sessionId).toBe("sess_multi");
    expect(session.turnCount).toBe(2);
    expect(session.history).toHaveLength(2);
    expect(session.lastTurn?.state).toBe("completed");
  });
});
