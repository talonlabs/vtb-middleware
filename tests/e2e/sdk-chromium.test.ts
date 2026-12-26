import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findChromeExecutable } from "@talonlabs/adapter-cdp";
import { createVoiceBrowser, type VoiceBrowser } from "@talonlabs/sdk";
import { SDK_CHROMIUM_HTML } from "./sdk-fixture.ts";

const ZH_CLICK_SEARCH = "\u70b9\u51fb\u641c\u7d22";
const MIXED_CLICK_SUBMIT = "\u70b9\u4e00\u4e0b Submit";
const MIXED_TYPE_EMAIL = "\u5728 Email \u6846\u91cc\u8f93\u5165 hello";

type LivePreset = "playwright" | "cdp";

interface LiveAvailability {
  playwright: boolean;
  cdp: boolean;
  chromeExecutable: string | null;
  reason: string;
}

async function detectPlaywrightChromium(): Promise<boolean> {
  try {
    const playwright = (await import("playwright")) as {
      chromium: { launch: (opts: { headless?: boolean }) => Promise<{ close: () => Promise<void> }> };
    };
    const browser = await playwright.chromium.launch({ headless: true });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

async function detectLiveAvailability(): Promise<LiveAvailability> {
  const playwright = await detectPlaywrightChromium();
  const chromeExecutable = await findChromeExecutable();
  return {
    playwright,
    cdp: chromeExecutable !== null,
    chromeExecutable,
    reason: [
      playwright ? "Playwright Chromium launched." : "Playwright Chromium is unavailable.",
      chromeExecutable
        ? `Chrome executable found at ${chromeExecutable}.`
        : "No Chrome or Chromium executable found.",
    ].join(" "),
  };
}

const availability = await detectLiveAvailability();

async function withSdkBrowser(
  preset: LivePreset,
  url: string,
  run: (browser: VoiceBrowser) => Promise<void>,
): Promise<void> {
  const browser = await createVoiceBrowser({
    adapter: preset,
    sessionId: `sess_sdk_${preset}_${Math.random().toString(16).slice(2)}`,
    connect: { headless: true },
  });
  try {
    const opened = await browser.speak(`open ${url}`);
    expect(opened.state).toBe("completed");
    await run(browser);
  } finally {
    await browser.close();
  }
}

async function snapshotNamed(browser: VoiceBrowser, name: string) {
  const snapshot = await browser.adapter.captureSnapshot({ sessionId: browser.sessionId });
  return snapshot.elements.find((element) => element.accessibleName === name) ?? null;
}

describe("live Chromium @talonlabs/sdk availability", () => {
  it("records whether Playwright and CDP Chromium are available", () => {
    expect(typeof availability.playwright).toBe("boolean");
    expect(typeof availability.cdp).toBe("boolean");
    if (!availability.playwright || !availability.cdp) {
      console.warn(`Skipping some live SDK Chromium assertions: ${availability.reason}`);
    }
  });
});

for (const preset of ["playwright", "cdp"] as const) {
  const enabled = preset === "playwright" ? availability.playwright : availability.cdp;

  describe.skipIf(!enabled)(`live Chromium @talonlabs/sdk ${preset}`, () => {
    let server: Server;
    let url: string;

    beforeAll(async () => {
      server = createServer((_request, response) => {
        response.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        });
        response.end(SDK_CHROMIUM_HTML);
      });
      const listening = Promise.withResolvers<void>();
      server.once("error", listening.reject);
      server.listen(0, "127.0.0.1", () => listening.resolve());
      await listening.promise;
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      url = `http://127.0.0.1:${port}/`;
    });

    afterAll(async () => {
      server.closeAllConnections();
      const closed = Promise.withResolvers<void>();
      server.close((error) => {
        if (error) {
          closed.reject(error);
          return;
        }
        closed.resolve();
      });
      await closed.promise;
    });

    it(
      "scrolls Submit into view without an extra default page scroll",
      async () => {
        await withSdkBrowser(preset, url, async (browser) => {
          const before = await browser.adapter.captureSnapshot({ sessionId: browser.sessionId });
          const submitBefore = before.elements.find((element) => element.accessibleName === "Submit");
          expect(submitBefore).toBeTruthy();
          expect(submitBefore!.boundingBox.y).toBeGreaterThan(before.viewport.height);

          const scrolled = await browser.speak("scroll to Submit");
          expect(scrolled.state).toBe("completed");
          expect(scrolled.intent?.action).toBe("scroll");
          expect(scrolled.intent?.target?.normalized).toBe("Submit");
          expect(scrolled.result?.success).toBe(true);

          const after = await browser.adapter.captureSnapshot({ sessionId: browser.sessionId });
          const submitAfter = after.elements.find((element) => element.accessibleName === "Submit");
          expect(submitAfter).toBeTruthy();
          expect(submitAfter!.boundingBox.y).toBeGreaterThanOrEqual(0);
          expect(submitAfter!.boundingBox.y).toBeLessThan(after.viewport.height);
        });
      },
      45_000,
    );

    it(
      "resolves bare select Express across multiple dropdowns from attributes.options",
      async () => {
        await withSdkBrowser(preset, url, async (browser) => {
          const snapshot = await browser.adapter.captureSnapshot({ sessionId: browser.sessionId });
          const shipping = snapshot.elements.find((element) => element.accessibleName === "Shipping");
          const language = snapshot.elements.find((element) => element.accessibleName === "Language");
          expect(shipping?.attributes.options).toContain("Express");
          expect(language?.attributes.options).toContain("EN");

          const selected = await browser.speak("select Express");
          expect(selected.state).toBe("completed");
          expect(selected.intent?.target?.normalized).toBe("Shipping");
          expect(selected.intent?.parameters.value).toBe("Express");

          const after = await snapshotNamed(browser, "Shipping");
          expect(after?.text === "Express" || after?.attributes.value === "Express").toBe(true);
          const languageAfter = await snapshotNamed(browser, "Language");
          expect(languageAfter?.text === "EN" || languageAfter?.attributes.value === "EN").toBe(true);
        });
      },
      45_000,
    );

    it(
      "runs bilingual click and form typing, including spoken email dictation",
      async () => {
        await withSdkBrowser(preset, url, async (browser) => {
          const english = await browser.speak("click Search");
          expect(english.state).toBe("completed");

          const chinese = await browser.speak(ZH_CLICK_SEARCH);
          expect(chinese.state).toBe("completed");
          expect(chinese.intent?.language.locale).toBe("zh");

          const mixed = await browser.speak(MIXED_CLICK_SUBMIT);
          expect(mixed.state).toBe("completed");

          const dictated = await browser.speak("fill Email with bob at example dot com");
          expect(dictated.state).toBe("completed");
          expect(dictated.intent?.parameters.text).toBe("bob@example.com");
          const email = await snapshotNamed(browser, "Email");
          expect(email?.text).toBe("bob@example.com");

          const literal = await browser.speak("fill Message with look at this");
          expect(literal.state).toBe("completed");
          expect(literal.intent?.parameters.text).toBe("look at this");
          const message = await snapshotNamed(browser, "Message");
          expect(message?.text).toBe("look at this");

          const mixedType = await browser.speak(MIXED_TYPE_EMAIL);
          expect(mixedType.state).toBe("completed");
        });
      },
      60_000,
    );

    it(
      "cancels high-risk Delete with 0 false executions, then succeeds on confirm",
      async () => {
        await withSdkBrowser(preset, url, async (browser) => {
          const pending = await browser.speak("click Delete");
          expect(pending.state).toBe("awaiting_confirmation");
          expect(pending.confirmationRequired).toBe(true);

          const canceled = await browser.speak("cancel");
          expect(canceled.state).toBe("canceled");
          const afterCancel = await snapshotNamed(browser, "Delete");
          expect(afterCancel?.attributes["data-deleted"]).not.toBe("true");

          const pendingAgain = await browser.speak("click Delete");
          expect(pendingAgain.state).toBe("awaiting_confirmation");
          const stillSafe = await snapshotNamed(browser, "Delete");
          expect(stillSafe?.attributes["data-deleted"]).not.toBe("true");

          const confirmed = await browser.speak("yes");
          expect(confirmed.state).toBe("completed");
          expect(confirmed.result?.success).toBe(true);
          const afterConfirm = await snapshotNamed(browser, "Delete");
          expect(afterConfirm?.attributes["data-deleted"]).toBe("true");
        });
      },
      45_000,
    );
  });
}
