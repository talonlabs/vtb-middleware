import { afterEach, describe, expect, it } from "vitest";
import type { VoiceBrowser } from "../src/index.ts";
import {
  MIXED_NAVIGATE,
  MIXED_SCREENSHOT,
  MIXED_SCROLL_DOWN,
  MIXED_SELECT_COUNTRY,
  ZH_CLICK_SECOND_SAVE,
  ZH_GO_BACK,
  ZH_OPEN_URL,
  ZH_SCREENSHOT,
  ZH_SCROLL_DOWN,
  ZH_SELECT_COUNTRY,
  createMockBrowser,
  spyExecute,
} from "./helpers.ts";

describe("@talonlabs/sdk page-level commands, dictation, and ordinals", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("normalizes spoken email dictation instead of typing the words", async () => {
    browser = await createMockBrowser();
    const typed = await browser.speak("fill Email with bob at example dot com");
    expect(typed.state).toBe("completed");
    expect(typed.intent?.action).toBe("type");
    expect(typed.intent?.parameters.text).toBe("bob@example.com");
  });

  it("resolves a single-command English ordinal against duplicate Save buttons", async () => {
    browser = await createMockBrowser();
    const outcome = await browser.speak("click the second Save");
    expect(outcome.state).toBe("completed");
    expect(outcome.intent?.target?.ordinal).toBe(2);
    expect(outcome.envelope?.selectedCandidate?.elementId).toBe("el_save_footer");
  });

  it("resolves a single-command Chinese ordinal against duplicate Save buttons", async () => {
    browser = await createMockBrowser();
    const outcome = await browser.speak(ZH_CLICK_SECOND_SAVE);
    expect(outcome.state).toBe("completed");
    expect(outcome.intent?.target?.ordinal).toBe(2);
    expect(outcome.result?.success).toBe(true);
  });

  it("executes English page-level scroll, screenshot, navigate, and select", async () => {
    browser = await createMockBrowser();
    const calls = spyExecute(browser.adapter);

    const scrolled = await browser.speak("scroll down");
    expect(scrolled.state).toBe("completed");
    expect(scrolled.intent?.action).toBe("scroll");

    const top = await browser.speak("scroll to top");
    expect(top.state).toBe("completed");

    const shot = await browser.speak("take a screenshot");
    expect(shot.state).toBe("completed");
    expect(shot.intent?.action).toBe("screenshot");

    const selected = await browser.speak("select CN from Country");
    expect(selected.state).toBe("completed");
    expect(selected.intent?.action).toBe("select");
    expect(selected.intent?.parameters.value).toBe("CN");

    const navigated = await browser.speak("open https://example.test/next");
    expect(navigated.state).toBe("completed");
    expect(navigated.result?.postAction.url).toBe("https://example.test/next");

    const back = await browser.speak("go back");
    expect(back.state).toBe("completed");
    expect(back.result?.postAction.url).toBe("https://example.test/sdk");

    const forward = await browser.speak("go forward");
    expect(forward.state).toBe("completed");
    expect(forward.result?.postAction.url).toBe("https://example.test/next");
    expect(calls.length).toBeGreaterThanOrEqual(7);
  });

  it("executes Chinese and mixed page-level commands", async () => {
    browser = await createMockBrowser();

    expect((await browser.speak(ZH_SCROLL_DOWN)).state).toBe("completed");
    expect((await browser.speak(ZH_SCREENSHOT)).intent?.action).toBe("screenshot");
    expect((await browser.speak(ZH_SELECT_COUNTRY)).intent?.parameters.value).toBe("CN");
    const opened = await browser.speak(ZH_OPEN_URL);
    expect(opened.result?.postAction.url).toBe("https://example.test/next");
    const back = await browser.speak(ZH_GO_BACK);
    expect(back.result?.postAction.url).toBe("https://example.test/sdk");

    expect((await browser.speak(MIXED_SCROLL_DOWN)).state).toBe("completed");
    expect((await browser.speak(MIXED_SCREENSHOT)).intent?.action).toBe("screenshot");
    expect((await browser.speak(MIXED_SELECT_COUNTRY)).state).toBe("completed");
    const mixedNav = await browser.speak(MIXED_NAVIGATE);
    expect(mixedNav.result?.postAction.url).toBe("https://example.test/mixed");
  });
});
