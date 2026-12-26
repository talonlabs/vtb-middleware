import {
  AdapterError,
  type MockElement,
  type MockPage,
} from "@talonlabs/adapter-spi";
import { parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { CdpBrowserAdapter } from "../src/index.ts";
import {
  isDetachedCdpError,
  isNotSelectElementError,
  mapCdpError,
} from "../src/errors.ts";
import { createConformanceCdpPage } from "./fake-cdp-page.ts";

const SESSION = {
  sessionId: "sess_cdp_spa",
  intentId: "intent_cdp_spa",
};

function fpFor(id: string): string {
  return `fp_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`;
}

function element(
  id: string,
  role: string,
  accessibleName: string,
  overrides: Partial<MockElement> = {},
): MockElement {
  return {
    elementId: `el_${id}`,
    fingerprint: fpFor(id),
    role,
    accessibleName,
    text: accessibleName,
    tagName: "button",
    attributes: { id },
    boundingBox: { x: 24, y: 24, width: 140, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    ...overrides,
  };
}

function spaPage(): MockPage {
  return {
    url: "https://example.test/spa",
    title: "SPA Widgets",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements: [
      element("spa-tab-overview", "tab", "Overview", {
        attributes: { id: "spa-tab-overview", role: "tab", "aria-selected": "true" },
      }),
      element("spa-tab-billing", "tab", "Billing", {
        attributes: { id: "spa-tab-billing", role: "tab", "aria-selected": "false" },
      }),
      element("spa-alerts", "switch", "Enable alerts", {
        attributes: { id: "spa-alerts", role: "switch", "aria-checked": "false" },
      }),
      element("spa-plan", "combobox", "Plan", {
        tagName: "div",
        attributes: { id: "spa-plan", role: "combobox", "aria-expanded": "false" },
        boundingBox: { x: 24, y: 120, width: 240, height: 32 },
      }),
      element("spa-opt-basic", "option", "Basic", {
        tagName: "div",
        attributes: { id: "spa-opt-basic", role: "option", "data-value": "Basic" },
      }),
      element("spa-opt-pro", "option", "Pro", {
        tagName: "div",
        attributes: { id: "spa-opt-pro", role: "option", "data-value": "Pro" },
      }),
      element("spa-save", "button", "Save", {
        tagName: "button",
      }),
      element("spa-save-hidden", "button", "Save", {
        visible: false,
        attributes: { id: "spa-save-hidden", "aria-hidden": "true" },
      }),
      element("spa-delete", "button", "Delete", {
        enabled: false,
        attributes: { id: "spa-delete", role: "button", "aria-disabled": "true" },
      }),
    ],
  };
}

function actionOptions(actionId: string, signal?: AbortSignal) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
    signal,
  };
}

describe("CDP Direct SPA/ARIA hardening", () => {
  it("captures ARIA widget roles, state attributes, and hides inactive duplicates", async () => {
    const adapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ page: spaPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const snapshot = parseDOMSnapshot(
      await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
    );
    const byName = new Map(snapshot.elements.map((item) => [item.accessibleName, item]));
    expect(byName.get("Overview")?.role).toBe("tab");
    expect(byName.get("Overview")?.attributes["aria-selected"]).toBe("true");
    expect(byName.get("Billing")?.role).toBe("tab");
    expect(byName.get("Enable alerts")?.role).toBe("switch");
    expect(byName.get("Enable alerts")?.attributes["aria-checked"]).toBe("false");
    expect(byName.get("Plan")?.role).toBe("combobox");
    expect(byName.get("Plan")?.attributes["aria-expanded"]).toBe("false");
    expect(byName.get("Basic")?.role).toBe("option");
    expect(byName.get("Pro")?.role).toBe("option");
    expect(byName.get("Delete")?.enabled).toBe(false);
    expect(snapshot.elements.filter((item) => item.accessibleName === "Save")).toHaveLength(1);
    await adapter.disconnect();
  });

  it("clicks ARIA tab and switch targets", async () => {
    const adapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ page: spaPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const tab = await adapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-tab-billing") },
      actionOptions("act_tab"),
    );
    const toggle = await adapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-alerts") },
      actionOptions("act_switch"),
    );
    expect(tab.success).toBe(true);
    expect(toggle.success).toBe(true);
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const focused = snapshot.elements.find((item) => item.focused);
    expect(focused?.accessibleName).toBe("Enable alerts");
    await adapter.disconnect();
  });

  it("falls back to clicking a uniquely matched ARIA option for combobox select", async () => {
    const adapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ page: spaPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "select", fingerprint: fpFor("spa-plan"), value: "Pro" },
      actionOptions("act_select"),
    );
    expect(result.success).toBe(true);
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    expect(snapshot.elements.find((item) => item.focused)?.accessibleName).toBe("Pro");
    await adapter.disconnect();
  });

  it("fails closed when ARIA options are missing or ambiguous", async () => {
    const missingPage = spaPage();
    missingPage.elements = missingPage.elements.filter(
      (item) => item.attributes.id !== "spa-opt-pro",
    );
    const missingAdapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ page: missingPage }),
    });
    await missingAdapter.connect({ sessionId: SESSION.sessionId });
    const missing = await missingAdapter.executeAction(
      { type: "select", fingerprint: fpFor("spa-plan"), value: "Pro" },
      actionOptions("act_select_missing"),
    );
    expect(missing.success).toBe(false);
    expect(missing.errorCode).toBe("ELEMENT_NOT_FOUND");
    await missingAdapter.disconnect();

    const ambiguousPage = spaPage();
    ambiguousPage.elements.push(
      element("spa-opt-pro-2", "option", "Pro", {
        tagName: "div",
        attributes: { id: "spa-opt-pro-2", role: "option", "data-value": "Pro" },
      }),
    );
    const ambiguousAdapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ page: ambiguousPage }),
    });
    await ambiguousAdapter.connect({ sessionId: SESSION.sessionId });
    const ambiguous = await ambiguousAdapter.executeAction(
      { type: "select", fingerprint: fpFor("spa-plan"), value: "Pro" },
      actionOptions("act_select_ambiguous"),
    );
    expect(ambiguous.success).toBe(false);
    expect(ambiguous.errorCode).toBe("ELEMENT_NOT_FOUND");
    expect(ambiguous.errorMessage).toContain("failing closed");
    await ambiguousAdapter.disconnect();
  });

  it("never executes a disabled or aria-disabled control", async () => {
    const adapter = new CdpBrowserAdapter({
      page: createConformanceCdpPage({ page: spaPage() }),
    });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-delete") },
      actionOptions("act_disabled"),
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("ELEMENT_NOT_INTERACTABLE");
    await adapter.disconnect();
  });

  it("retries a stale-element click when the re-located target identity matches", async () => {
    const page = createConformanceCdpPage({
      page: spaPage(),
      staleOnce: new Set(["#spa-save"]),
    });
    const adapter = new CdpBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-save") },
      actionOptions("act_stale_ok"),
    );
    expect(result.success).toBe(true);
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    expect(snapshot.elements.find((item) => item.focused)?.accessibleName).toBe("Save");
    await adapter.disconnect();
  });

  it("fails closed when a stale target re-locates to a different element", async () => {
    const page = createConformanceCdpPage({
      page: spaPage(),
      staleOnce: new Set(["#spa-save"]),
      onDetach: (cloned) => {
        const target = cloned.elements.find((item) => item.attributes.id === "spa-save");
        if (target) {
          target.accessibleName = "Save draft";
          target.text = "Save draft";
        }
      },
    });
    const adapter = new CdpBrowserAdapter({ page });
    await adapter.connect({ sessionId: SESSION.sessionId });
    await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-save") },
      actionOptions("act_stale_changed"),
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("ELEMENT_NOT_FOUND");
    expect(result.errorMessage).toContain("different element");
    const snapshot = await adapter.captureSnapshot({ sessionId: SESSION.sessionId });
    expect(snapshot.elements.some((item) => item.focused)).toBe(false);
    await adapter.disconnect();
  });

  it("fails closed when a stale target is missing or ambiguously identified", async () => {
    const missingPage = createConformanceCdpPage({
      page: spaPage(),
      detachOnce: new Set(["#spa-save"]),
      onDetach: (cloned) => {
        cloned.elements = cloned.elements.filter((item) => item.attributes.id !== "spa-save");
      },
    });
    const missingAdapter = new CdpBrowserAdapter({ page: missingPage });
    await missingAdapter.connect({ sessionId: SESSION.sessionId });
    await missingAdapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const missing = await missingAdapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-save") },
      actionOptions("act_stale_missing"),
    );
    expect(missing.success).toBe(false);
    expect(missing.errorCode).toBe("ELEMENT_NOT_FOUND");
    await missingAdapter.disconnect();

    const ambiguousPage = createConformanceCdpPage({
      page: spaPage(),
      detachOnce: new Set(["#spa-save"]),
      onDetach: (cloned) => {
        const original = cloned.elements.find((item) => item.attributes.id === "spa-save");
        if (original) {
          original.attributes = { id: "spa-save-old" };
        }
        cloned.elements.push(
          element("spa-save", "button", "Save", { elementId: "el_spa_save_new" }),
          element("spa-save-copy", "button", "Save", {
            elementId: "el_spa_save_copy",
            attributes: { id: "spa-save" },
          }),
        );
      },
    });
    const ambiguousAdapter = new CdpBrowserAdapter({ page: ambiguousPage });
    await ambiguousAdapter.connect({ sessionId: SESSION.sessionId });
    await ambiguousAdapter.captureSnapshot({ sessionId: SESSION.sessionId });
    const ambiguous = await ambiguousAdapter.executeAction(
      { type: "click", fingerprint: fpFor("spa-save") },
      actionOptions("act_stale_ambiguous"),
    );
    expect(ambiguous.success).toBe(false);
    expect(ambiguous.errorCode).toBe("ELEMENT_NOT_FOUND");
    expect(ambiguous.errorMessage).toContain("Ambiguous stale target");
    await ambiguousAdapter.disconnect();
  });

  it("classifies stale-element, non-select, and timeout failures cleanly", () => {
    const stale = new Error(
      "Stale element reference: element is not attached to the document",
    );
    expect(isDetachedCdpError(stale)).toBe(true);
    const staleMapped = mapCdpError(stale);
    expect(staleMapped).toBeInstanceOf(AdapterError);
    expect(staleMapped.code).toBe("ELEMENT_NOT_FOUND");
    expect(staleMapped.retryable).toBe(true);

    const detachedCdp = new Error(
      "Could not find node with given id",
    );
    expect(isDetachedCdpError(detachedCdp)).toBe(true);
    expect(mapCdpError(detachedCdp).code).toBe("ELEMENT_NOT_FOUND");

    const notSelect = new Error("Element is not a <select> element");
    expect(isNotSelectElementError(notSelect)).toBe(true);
    expect(mapCdpError(notSelect).code).toBe("ELEMENT_NOT_INTERACTABLE");

    const timeout = new Error("Timed out waiting for page load");
    expect(mapCdpError(timeout).code).toBe("TIMEOUT");

    const navigation = new Error("net::ERR_CONNECTION_REFUSED");
    expect(mapCdpError(navigation).code).toBe("NAVIGATION_FAILED");

    const invalidOption = new Error('Unknown option "Pro"');
    expect(mapCdpError(invalidOption).code).toBe("INVALID_ACTION");
  });
});
