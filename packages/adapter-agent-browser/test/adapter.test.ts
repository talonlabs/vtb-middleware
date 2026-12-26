import { AdapterError, CONFORMANCE_FINGERPRINTS, isAdapterError, type MockPage } from "@talonlabs/adapter-spi";
import { parseActionResult, parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { AgentBrowserAdapter } from "../src/index.ts";
import { createConformanceAgentBrowserClient, FakeAgentBrowserClient } from "./fake-client.ts";

const SESSION = {
  sessionId: "sess_ab",
  intentId: "intent_ab",
};

function executeOptions(actionId: string, signal?: AbortSignal) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
    signal,
  };
}

describe("AgentBrowserAdapter", () => {
  it("maps ref snapshots onto protocol fingerprints from the conformance page", async () => {
    const adapter = new AgentBrowserAdapter({ client: createConformanceAgentBrowserClient() });
    await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: SESSION.sessionId }));
    expect(snapshot.elements.some((element) => element.fingerprint === CONFORMANCE_FINGERPRINTS.submit)).toBe(
      true,
    );
    const saveButtons = snapshot.elements.filter((element) => element.accessibleName === "Save");
    expect(saveButtons.length).toBeGreaterThanOrEqual(2);
    expect(saveButtons.every((element) => element.duplicateName.ambiguous)).toBe(true);
    await adapter.disconnect();
  });

  it("issues click commands against snapshot refs", async () => {
    const client = createConformanceAgentBrowserClient();
    const adapter = new AgentBrowserAdapter({ client });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
      executeOptions("act_click_ref"),
    );
    expect(result.success).toBe(true);
    expect(client.commands.some((command) => command[0] === "click" && String(command[1]).startsWith("@"))).toBe(
      true,
    );
    await adapter.disconnect();
  });

  it("maps unknown refs to ELEMENT_NOT_FOUND", async () => {
    const adapter = new AgentBrowserAdapter({ client: createConformanceAgentBrowserClient() });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: "fp_missing" },
      executeOptions("act_missing"),
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("ELEMENT_NOT_FOUND");
    await adapter.disconnect();
  });

  it("aborts an in-flight command when the barge-in signal fires", async () => {
    const adapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ actionDelayMs: 80 }),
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

  it("rejects snapshot calls before connect", async () => {
    const adapter = new AgentBrowserAdapter({ client: createConformanceAgentBrowserClient() });
    await expect(adapter.captureSnapshot({ sessionId: SESSION.sessionId })).rejects.toSatisfy(
      (error: unknown) => isAdapterError(error) && error.code === "NOT_CONNECTED",
    );
  });

  it("scrolls a targeted element into view without a follow-up page scroll", async () => {
    const client = new FakeAgentBrowserClient({ page: tallSubmitPage() });
    const adapter = new AgentBrowserAdapter({ client });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const submit = snapshot.elements.find((element) => element.accessibleName === "Submit");
    expect(submit).toBeDefined();

    const targeted = await adapter.executeAction(
      { type: "scroll", direction: "down", fingerprint: submit!.fingerprint },
      executeOptions("act_scroll_target"),
    );
    expect(targeted.success).toBe(true);
    expect(client.commands.some((command) => command[0] === "scrollintoview")).toBe(true);
    expect(client.commands.some((command) => command[0] === "scroll")).toBe(false);
    expect(client.scrollY).toBeGreaterThan(0);

    const paged = await adapter.executeAction(
      { type: "scroll", direction: "down", amount: 200 },
      executeOptions("act_scroll_page"),
    );
    expect(paged.success).toBe(true);
    expect(client.commands.some((command) => command[0] === "scroll" && command[1] === "down")).toBe(
      true,
    );
    await adapter.disconnect();
  });

  it("exposes select option labels on snapshot attributes", async () => {
    const adapter = new AgentBrowserAdapter({
      client: new FakeAgentBrowserClient({ page: multiDropdownPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const shipping = snapshot.elements.find((element) => element.accessibleName === "Shipping");
    const language = snapshot.elements.find((element) => element.accessibleName === "Language");
    expect(shipping?.attributes.options).toBe("Standard,Express");
    expect(language?.attributes.options).toBe("EN,ZH");
    await adapter.disconnect();
  });

  it("returns a protocol ActionResult for a successful type action", async () => {
    const adapter = new AgentBrowserAdapter({ client: createConformanceAgentBrowserClient() });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "user@example.test" },
      executeOptions("act_type"),
    );
    const { screenshot: _screenshot, ...protocolResult } = result;
    expect(parseActionResult(protocolResult).success).toBe(true);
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
