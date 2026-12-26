import { AdapterError, CONFORMANCE_FINGERPRINTS, isAdapterError, type MockPage } from "@talonlabs/adapter-spi";
import { parseActionResult, parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { CdpBrowserAdapter } from "../src/index.ts";
import { createConformanceCdpPage, FakeCdpPage } from "./fake-cdp-page.ts";

const SESSION = {
  sessionId: "sess_cdp",
  intentId: "intent_cdp",
};

function executeOptions(actionId: string, signal?: AbortSignal) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
    signal,
  };
}

describe("CdpBrowserAdapter", () => {
  it("connects with an injected page and captures a protocol-valid snapshot", async () => {
    const adapter = new CdpBrowserAdapter({ page: createConformanceCdpPage() });
    await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
    const snapshot = parseDOMSnapshot(
      await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
    );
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
    const adapter = new CdpBrowserAdapter({ page: createConformanceCdpPage() });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await expect(adapter.connect({ sessionId: SESSION.sessionId })).rejects.toSatisfy(
      (error: unknown) => isAdapterError(error) && error.code === "ALREADY_CONNECTED",
    );
    await adapter.disconnect();
  });

  it("declares CDP Direct capabilities honestly", () => {
    const adapter = new CdpBrowserAdapter({ page: createConformanceCdpPage() });
    const capabilities = adapter.getCapabilities();
    expect(capabilities.adapterId).toBe("cdp-direct");
    expect(capabilities.snapshotFormat).toBe("vtb.dom.v1");
    expect(capabilities.supportsAbort).toBe(true);
    expect(capabilities.supportsScreenshot).toBe(true);
    expect(capabilities.supportsMultipleTabs).toBe(false);
    expect(capabilities.supportsFrames).toBe(false);
    expect(capabilities.actions).toEqual([
      "click",
      "type",
      "select",
      "scroll",
      "navigate",
      "screenshot",
    ]);
  });

  it("retries a click after a detached element error", async () => {
    const page = createConformanceCdpPage({ detachOnce: new Set(["#submit"]) });
    const adapter = new CdpBrowserAdapter({ page, staleRetryCount: 2 });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_retry"),
    );
    expect(result.success).toBe(true);
    await adapter.disconnect();
  });

  it("maps timeout errors to TIMEOUT", async () => {
    const page = createConformanceCdpPage();
    page.click = async () => {
      const error = new Error("Timeout 30000ms exceeded");
      error.name = "TimeoutError";
      throw error;
    };
    const adapter = new CdpBrowserAdapter({ page });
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
    const adapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ actionDelayMs: 80 }),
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

  it("appends text when clear is false", async () => {
    const page = createConformanceCdpPage();
    const adapter = new CdpBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const first = await adapter.executeAction(
      { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "user@example.test" },
      executeOptions("act_type_first"),
    );
    const second = await adapter.executeAction(
      {
        type: "type",
        fingerprint: CONFORMANCE_FINGERPRINTS.email,
        text: "!",
        clear: false,
      },
      executeOptions("act_type_append"),
    );
    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const email = snapshot.elements.find(
      (element) => element.fingerprint === CONFORMANCE_FINGERPRINTS.email,
    );
    expect(email?.text).toBe("user@example.test!");
    await adapter.disconnect();
  });

  it("scrolls a targeted element into view without a follow-up page scroll", async () => {
    const page = new FakeCdpPage({ page: tallSubmitPage() });
    const adapter = new CdpBrowserAdapter({ page });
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
    expect(page.pageScrollCount).toBe(0);
    expect(page.scrollY).toBeGreaterThan(0);

    const paged = await adapter.executeAction(
      { type: "scroll", direction: "down", amount: 200 },
      executeOptions("act_scroll_page"),
    );
    expect(paged.success).toBe(true);
    expect(page.pageScrollCount).toBe(1);
    await adapter.disconnect();
  });

  it("exposes select option labels on snapshot attributes", async () => {
    const adapter = new CdpBrowserAdapter({
      page: new FakeCdpPage({ page: multiDropdownPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const shipping = snapshot.elements.find((element) => element.accessibleName === "Shipping");
    const language = snapshot.elements.find((element) => element.accessibleName === "Language");
    expect(shipping?.attributes.options).toBe("Standard,Express");
    expect(language?.attributes.options).toBe("EN,ZH");
    await adapter.disconnect();
  });

  it("returns a protocol ActionResult without the screenshot extension fields", async () => {
    const adapter = new CdpBrowserAdapter({ page: createConformanceCdpPage() });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_shape"),
    );
    const { screenshot: _screenshot, ...protocolResult } = result;
    expect(parseActionResult(protocolResult).success).toBe(true);
    await adapter.disconnect();
  });

  it("uses a custom launcher and closes it on disconnect", async () => {
    const page = createConformanceCdpPage();
    let closed = false;
    const adapter = new CdpBrowserAdapter({
      launch: async () => ({
        page,
        close: async () => {
          closed = true;
        },
      }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    expect(snapshot.elements.length).toBeGreaterThan(0);
    await adapter.disconnect();
    expect(closed).toBe(true);
  });

  it("wraps launcher failures as NOT_CONNECTED", async () => {
    const adapter = new CdpBrowserAdapter({
      launch: async () => {
        throw new Error("launcher exploded");
      },
    });
    await expect(adapter.connect({ sessionId: SESSION.sessionId })).rejects.toSatisfy(
      (error: unknown) => isAdapterError(error) && error.code === "NOT_CONNECTED",
    );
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
