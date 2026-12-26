import { AdapterError, CONFORMANCE_FINGERPRINTS, isAdapterError, type MockPage } from "@talonlabs/adapter-spi";
import { parseActionResult, parseDOMSnapshot } from "@talonlabs/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PlaywrightBrowserAdapter } from "../src/index.ts";
import { createConformancePlaywrightPage, FakePlaywrightPage } from "./fake-page.ts";

const SESSION = {
  sessionId: "sess_pw",
  intentId: "intent_pw",
};

function executeOptions(actionId: string, signal?: AbortSignal) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
    signal,
  };
}

describe("PlaywrightBrowserAdapter", () => {
  it("connects with an injected page and captures a protocol-valid snapshot", async () => {
    const adapter = new PlaywrightBrowserAdapter({ page: createConformancePlaywrightPage() });
    await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: SESSION.sessionId }));
    expect(snapshot.elements.map((element) => element.fingerprint)).toEqual(
      expect.arrayContaining([
        CONFORMANCE_FINGERPRINTS.submit,
        CONFORMANCE_FINGERPRINTS.email,
        CONFORMANCE_FINGERPRINTS.country,
      ]),
    );
    await adapter.disconnect();
  });

  it("rejects a second connect with ALREADY_CONNECTED", async () => {
    const adapter = new PlaywrightBrowserAdapter({ page: createConformancePlaywrightPage() });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await expect(adapter.connect({ sessionId: SESSION.sessionId })).rejects.toSatisfy(
      (error: unknown) => isAdapterError(error) && error.code === "ALREADY_CONNECTED",
    );
    await adapter.disconnect();
  });

  it("retries a click after a detached element error", async () => {
    const page = createConformancePlaywrightPage({ detachOnce: new Set(["#submit"]) });
    const adapter = new PlaywrightBrowserAdapter({ page, detachedRetryCount: 2 });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_retry"),
    );
    expect(result.success).toBe(true);
    await adapter.disconnect();
  });

  it("maps Playwright timeout errors to TIMEOUT", async () => {
    const page = createConformancePlaywrightPage();
    page.locator = () => ({
      click: async () => {
        const error = new Error("Timeout 30000ms exceeded");
        error.name = "TimeoutError";
        throw error;
      },
      fill: async () => undefined,
      selectOption: async () => [],
      boundingBox: async () => null,
      isVisible: async () => true,
      isEnabled: async () => true,
    });
    const adapter = new PlaywrightBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_timeout"),
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("TIMEOUT");
    await adapter.disconnect();
  });

  it("aborts an in-flight action when the barge-in signal fires", async () => {
    const adapter = new PlaywrightBrowserAdapter({
      page: createConformancePlaywrightPage({ actionDelayMs: 80 }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const controller = new AbortController();
    const pending = adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_inflight", controller.signal),
    );
    controller.abort();
    await expect(pending).rejects.toSatisfy(
      (error: unknown) => error instanceof AdapterError && error.code === "ABORTED",
    );
    await adapter.disconnect();
  });

  it("scrolls a targeted element into view without a follow-up page wheel", async () => {
    const page = new FakePlaywrightPage({
      page: tallSubmitPage(),
    });
    const adapter = new PlaywrightBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const submit = snapshot.elements.find((element) => element.accessibleName === "Submit");
    expect(submit).toBeDefined();

    const targeted = await adapter.executeAction(
      { type: "scroll", direction: "down", fingerprint: submit!.fingerprint },
      executeOptions("act_scroll_target"),
    );
    expect(targeted.success).toBe(true);
    expect(page.scrollIntoViewCount).toBe(1);
    expect(page.wheelCount).toBe(0);
    expect(page.scrollY).toBeGreaterThan(0);

    const paged = await adapter.executeAction(
      { type: "scroll", direction: "down", amount: 200 },
      executeOptions("act_scroll_page"),
    );
    expect(paged.success).toBe(true);
    expect(page.wheelCount).toBe(1);
    await adapter.disconnect();
  });

  it("exposes select option labels on snapshot attributes", async () => {
    const adapter = new PlaywrightBrowserAdapter({
      page: new FakePlaywrightPage({ page: multiDropdownPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const shipping = snapshot.elements.find((element) => element.accessibleName === "Shipping");
    const language = snapshot.elements.find((element) => element.accessibleName === "Language");
    expect(shipping?.attributes.options).toBe("Standard,Express");
    expect(language?.attributes.options).toBe("EN,ZH");
    await adapter.disconnect();
  });

  it("clears before sequential typing when fill fails on a prefilled field", async () => {
    const page = createConformancePlaywrightPage();
    const email = page.page.elements.find((element) => element.fingerprint === CONFORMANCE_FINGERPRINTS.email);
    if (email) {
      email.value = "dodo";
      email.text = "dodo";
    }
    const originalLocator = page.locator.bind(page);
    page.locator = (selector: string) => {
      const locator = originalLocator(selector);
      return {
        click: (options) => locator.click(options),
        fill: async (value: string, options) => {
          if (value.length > 0) {
            throw new Error("fill is unavailable");
          }
          await locator.fill(value, options);
        },
        type: (text: string, options) => locator.type!(text, options),
        pressSequentially: (text: string, options) => locator.type!(text, options),
        selectOption: (value, options) => locator.selectOption(value, options),
        boundingBox: () => locator.boundingBox(),
        isVisible: () => locator.isVisible(),
        isEnabled: () => locator.isEnabled(),
      };
    };
    const adapter = new PlaywrightBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "fresh" },
      executeOptions("act_type_fallback_clear"),
    );
    expect(result.success).toBe(true);
    expect(page.page.elements.find((element) => element.fingerprint === CONFORMANCE_FINGERPRINTS.email)?.value).toBe(
      "fresh",
    );
    await adapter.disconnect();
  });

  it("fills a textbox with the original typed casing", async () => {
    const page = createConformancePlaywrightPage();
    const adapter = new PlaywrightBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "Alice.Example" },
      executeOptions("act_type_case"),
    );
    expect(result.success).toBe(true);
    expect(page.page.elements.find((element) => element.fingerprint === CONFORMANCE_FINGERPRINTS.email)?.value).toBe(
      "Alice.Example",
    );
    await adapter.disconnect();
  });

  it("returns a protocol ActionResult without the screenshot extension fields", async () => {
    const adapter = new PlaywrightBrowserAdapter({ page: createConformancePlaywrightPage() });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_shape"),
    );
    const { screenshot: _screenshot, ...protocolResult } = result;
    expect(parseActionResult(protocolResult).success).toBe(true);
    await adapter.disconnect();
  });
});

const PREFILLED_HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <label>Username <input id="username" value="dodo" /></label>
    <label>Search <input id="q" type="search" placeholder="Search" /></label>
  </body>
</html>`;

async function loadLivePage(): Promise<{
  page: {
    setContent(html: string): Promise<void>;
    evaluate<T>(fn: () => T | Promise<T>): Promise<T>;
    close(): Promise<void>;
  };
  close(): Promise<void>;
} | null> {
  try {
    const playwright = (await import("playwright")) as {
      chromium: {
        launch: (opts: { headless: boolean }) => Promise<{
          newPage: () => Promise<{
            setContent(html: string): Promise<void>;
            evaluate<T>(fn: () => T | Promise<T>): Promise<T>;
            close(): Promise<void>;
          }>;
          close: () => Promise<void>;
        }>;
      };
    };
    const browser = await playwright.chromium.launch({ headless: true });
    const page = await browser.newPage();
    return {
      page,
      close: async () => {
        await page.close();
        await browser.close();
      },
    };
  } catch {
    return null;
  }
}

describe("Playwright live fill overwrite", () => {
  let live: Awaited<ReturnType<typeof loadLivePage>> = null;

  beforeAll(async () => {
    live = await loadLivePage();
  });

  afterAll(async () => {
    await live?.close();
  });

  it("overwrites a prefilled textbox and fills a searchbox", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(PREFILLED_HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_pw_fill", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_pw_fill" }));
    const username = snapshot.elements.find((element) => element.accessibleName === "Username");
    const search = snapshot.elements.find((element) => element.role === "searchbox");
    expect(username).toBeDefined();
    expect(search).toBeDefined();

    const typedUser = await adapter.executeAction(
      { type: "type", fingerprint: username!.fingerprint, text: "alice" },
      { sessionId: "sess_pw_fill", intentId: "intent_pw_fill", actionId: "act_fill_user" },
    );
    const typedSearch = await adapter.executeAction(
      { type: "type", fingerprint: search!.fingerprint, text: "laptops" },
      { sessionId: "sess_pw_fill", intentId: "intent_pw_fill", actionId: "act_fill_search" },
    );
    expect(typedUser.success).toBe(true);
    expect(typedSearch.success).toBe(true);

    const values = await live.page.evaluate(() => ({
      username: (document.getElementById("username") as HTMLInputElement).value,
      search: (document.getElementById("q") as HTMLInputElement).value,
    }));
    expect(values.username).toBe("alice");
    expect(values.search).toBe("laptops");
    await adapter.disconnect();
  });
});

function tallSubmitPage(): MockPage {
  return {
    url: "https://example.test/scroll",
    title: "Scroll Fixture",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements: [
      {
        elementId: "el_submit",
        fingerprint: "fp_submit",
        role: "button",
        accessibleName: "Submit",
        text: "Submit",
        tagName: "button",
        attributes: { id: "submit" },
        boundingBox: { x: 24, y: 980, width: 96, height: 32 },
        visible: true,
        enabled: true,
        focused: false,
      },
    ],
  };
}

function multiDropdownPage(): MockPage {
  return {
    url: "https://example.test/select",
    title: "Select Fixture",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements: [
      {
        elementId: "el_shipping",
        fingerprint: "fp_shipping",
        role: "combobox",
        accessibleName: "Shipping",
        text: "Standard",
        tagName: "select",
        attributes: { id: "shipping" },
        boundingBox: { x: 24, y: 24, width: 160, height: 32 },
        visible: true,
        enabled: true,
        focused: false,
        value: "Standard",
        options: ["Standard", "Express"],
      },
      {
        elementId: "el_language",
        fingerprint: "fp_language",
        role: "combobox",
        accessibleName: "Language",
        text: "EN",
        tagName: "select",
        attributes: { id: "language" },
        boundingBox: { x: 24, y: 72, width: 160, height: 32 },
        visible: true,
        enabled: true,
        focused: false,
        value: "EN",
        options: ["EN", "ZH"],
      },
    ],
  };
}
