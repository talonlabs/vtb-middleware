import type { BrowserAdapter, MockPage } from "@talonlabs/adapter-spi";
import { AgentBrowserAdapter } from "@talonlabs/adapter-agent-browser";
import { PlaywrightBrowserAdapter } from "@talonlabs/adapter-playwright";
import { extractSnapshot } from "@talonlabs/dom-extractor";
import { parseDOMSnapshot, type DOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { createConformanceAgentBrowserClient } from "../../packages/adapter-agent-browser/test/fake-client.ts";
import { createConformancePlaywrightPage } from "../../packages/adapter-playwright/test/fake-page.ts";
import { capture } from "../../packages/dom-extractor/test/helpers.ts";
import {
  PlaywrightAgentBrowserClient,
  launchChromiumPage,
} from "../../examples/e2e-runner/adapters/chromium.ts";
import { detectChromium } from "../../examples/e2e-runner/index.ts";
import { createSpaMockPage, startSpaServer } from "./spa-fixture.ts";

const SESSION = {
  sessionId: "sess_spa_e2e",
  intentId: "intent_spa_e2e",
};

function actionOptions(actionId: string) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
  };
}

function findByName(snapshot: DOMSnapshot, name: string) {
  const matches = snapshot.elements.filter((element) => element.accessibleName === name);
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

function createMockAdapters(page: MockPage): Array<{ name: string; adapter: BrowserAdapter }> {
  return [
    {
      name: "playwright",
      adapter: new PlaywrightBrowserAdapter({
        page: createConformancePlaywrightPage({ page }),
      }),
    },
    {
      name: "agent-browser",
      adapter: new AgentBrowserAdapter({
        client: createConformanceAgentBrowserClient({ page }),
      }),
    },
  ];
}

async function assertSpaMockFlow(adapter: BrowserAdapter): Promise<void> {
  await adapter.connect({ sessionId: SESSION.sessionId });
  try {
    const initial = parseDOMSnapshot(
      await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
    );
    const names = initial.elements.map((element) => element.accessibleName);
    expect(names).toEqual(
      expect.arrayContaining([
        "Overview",
        "Billing",
        "Search products",
        "Plan",
        "Enable alerts",
        "Save",
        "Delete",
      ]),
    );
    expect(names).not.toContain("Upgrade plan");
    expect(initial.elements.filter((element) => element.accessibleName === "Save")).toHaveLength(1);
    expect(findByName(initial, "Overview").role).toBe("tab");
    expect(findByName(initial, "Enable alerts").role).toBe("switch");
    expect(findByName(initial, "Plan").role).toBe("combobox");
    expect(findByName(initial, "Plan").attributes["aria-expanded"]).toBe("false");
    expect(findByName(initial, "Delete").enabled).toBe(false);

    const disabled = await adapter.executeAction(
      { type: "click", fingerprint: findByName(initial, "Delete").fingerprint },
      actionOptions("act_spa_delete"),
    );
    expect(disabled.success).toBe(false);
    expect(disabled.errorCode).toBe("ELEMENT_NOT_INTERACTABLE");

    const switchClick = await adapter.executeAction(
      { type: "click", fingerprint: findByName(initial, "Enable alerts").fingerprint },
      actionOptions("act_spa_switch"),
    );
    expect(switchClick.success).toBe(true);

    const selected = await adapter.executeAction(
      { type: "select", fingerprint: findByName(initial, "Plan").fingerprint, value: "Pro" },
      actionOptions("act_spa_select"),
    );
    expect(selected.success).toBe(true);
    const afterSelect = parseDOMSnapshot(
      await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
    );
    expect(afterSelect.elements.find((element) => element.focused)?.accessibleName).toBe("Pro");

    const saved = await adapter.executeAction(
      { type: "click", fingerprint: findByName(initial, "Save").fingerprint },
      actionOptions("act_spa_save"),
    );
    expect(saved.success).toBe(true);

    const tabClick = await adapter.executeAction(
      { type: "click", fingerprint: findByName(initial, "Billing").fingerprint },
      actionOptions("act_spa_tab"),
    );
    expect(tabClick.success).toBe(true);
  } finally {
    await adapter.disconnect();
  }
}

describe("multi-widget SPA smoke (mock drivers)", () => {
  it.each(["playwright", "agent-browser"])(
    "runs tab, switch, combobox, disabled, and duplicate flows via %s",
    async (kind) => {
      const adapters = createMockAdapters(createSpaMockPage());
      const entry = adapters.find((item) => item.name === kind);
      expect(entry).toBeDefined();
      await assertSpaMockFlow(entry!.adapter);
    },
  );
});

describe("multi-widget SPA extraction", () => {
  it("extracts roles, names, state metadata, and filters hidden/inert/disabled controls", () => {
    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          {
            nodeId: "root",
            parentId: null,
            tagName: "body",
            attributes: {},
            text: "",
            boundingBox: { x: 0, y: 0, width: 1280, height: 720 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "tablist",
            parentId: "root",
            tagName: "div",
            attributes: { role: "tablist" },
            visible: true,
          },
          {
            nodeId: "tab-overview",
            parentId: "tablist",
            tagName: "button",
            attributes: {
              id: "tab-overview",
              role: "tab",
              "aria-selected": "true",
            },
            text: "Overview",
            boundingBox: { x: 24, y: 80, width: 120, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "tab-billing",
            parentId: "tablist",
            tagName: "button",
            attributes: {
              id: "tab-billing",
              role: "tab",
              "aria-selected": "false",
            },
            text: "Billing",
            boundingBox: { x: 160, y: 80, width: 120, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "label-plan",
            parentId: "root",
            tagName: "label",
            text: "Plan",
            visible: true,
          },
          {
            nodeId: "spa-plan",
            parentId: "label-plan",
            tagName: "button",
            attributes: {
              id: "spa-plan",
              role: "combobox",
              "aria-expanded": "false",
            },
            boundingBox: { x: 24, y: 140, width: 180, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "spa-opt-pro",
            parentId: "root",
            tagName: "div",
            attributes: {
              id: "spa-opt-pro",
              role: "option",
              "aria-selected": "true",
            },
            text: "Pro",
            boundingBox: { x: 24, y: 180, width: 180, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "spa-alerts",
            parentId: "root",
            tagName: "button",
            attributes: {
              id: "spa-alerts",
              role: "switch",
              "aria-checked": "true",
            },
            text: "Enable alerts",
            boundingBox: { x: 24, y: 220, width: 180, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "spa-delete",
            parentId: "root",
            tagName: "button",
            attributes: {
              id: "spa-delete",
              role: "button",
              "aria-disabled": "true",
            },
            text: "Delete",
            boundingBox: { x: 24, y: 260, width: 120, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "legacy",
            parentId: "root",
            tagName: "div",
            attributes: {
              id: "legacy-dialog",
              role: "dialog",
              "aria-hidden": "true",
              inert: "",
            },
            visible: true,
          },
          {
            nodeId: "legacy-save",
            parentId: "legacy",
            tagName: "button",
            attributes: { id: "legacy-save" },
            text: "Save",
            boundingBox: { x: 24, y: 320, width: 100, height: 32 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "spa-save",
            parentId: "root",
            tagName: "button",
            attributes: { id: "spa-save" },
            text: "Save",
            boundingBox: { x: 24, y: 360, width: 100, height: 32 },
            visible: true,
            enabled: true,
          },
        ],
      }),
    );

    const byName = new Map(
      snapshot.elements.map((element) => [element.accessibleName, element]),
    );
    expect(byName.get("Overview")?.role).toBe("tab");
    expect(byName.get("Billing")?.role).toBe("tab");
    expect(byName.get("Plan")?.role).toBe("combobox");
    expect(byName.get("Plan")?.attributes["aria-expanded"]).toBe("false");
    expect(byName.get("Pro")?.role).toBe("option");
    expect(byName.get("Enable alerts")?.role).toBe("switch");
    expect(byName.get("Enable alerts")?.attributes["aria-checked"]).toBe("true");
    expect(byName.has("Delete")).toBe(false);
    expect(snapshot.elements.filter((element) => element.accessibleName === "Save")).toHaveLength(1);
  });
});

const availability = await detectChromium();

describe.skipIf(!availability.chromiumBinary)("multi-widget SPA live Chromium smoke", () => {
  it.each(["playwright", "agent-browser"])(
    "runs ARIA widget interactions via %s",
    async (kind) => {
      const server = await startSpaServer();
      let adapter: BrowserAdapter | undefined;
      let liveClient: PlaywrightAgentBrowserClient | undefined;
      try {
        if (kind === "playwright") {
          adapter = new PlaywrightBrowserAdapter({
            launch: async () => launchChromiumPage(server.url),
          });
        } else {
          liveClient = new PlaywrightAgentBrowserClient(server.url);
          adapter = new AgentBrowserAdapter({ client: liveClient });
        }
        await adapter.connect({ sessionId: SESSION.sessionId });
        await adapter.executeAction(
          { type: "navigate", url: server.url },
          actionOptions("act_spa_navigate"),
        );

        const initial = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
        );
        const names = initial.elements.map((element) => element.accessibleName);
        expect(names).toEqual(
          expect.arrayContaining([
            "Overview",
            "Billing",
            "Search products",
            "Plan",
            "Enable alerts",
            "Save",
            "Delete",
          ]),
        );
        expect(names).not.toContain("Upgrade plan");
        expect(names).not.toContain("Legacy search");
        expect(initial.elements.filter((element) => element.accessibleName === "Save")).toHaveLength(1);
        const overview = findByName(initial, "Overview");
        expect(overview.role).toBe("tab");
        expect(overview.attributes["aria-selected"]).toBe("true");
        const alerts = findByName(initial, "Enable alerts");
        expect(alerts.role).toBe("switch");
        expect(alerts.attributes["aria-checked"]).toBe("false");
        const plan = findByName(initial, "Plan");
        expect(plan.role).toBe("combobox");
        expect(plan.attributes["aria-expanded"]).toBe("false");
        const deleteButton = findByName(initial, "Delete");
        expect(deleteButton.enabled).toBe(false);

        const blocked = await adapter.executeAction(
          { type: "click", fingerprint: deleteButton.fingerprint },
          actionOptions("act_spa_delete"),
        );
        expect(blocked.success).toBe(false);
        expect(blocked.errorCode).toBe("ELEMENT_NOT_INTERACTABLE");

        const switchResult = await adapter.executeAction(
          { type: "click", fingerprint: alerts.fingerprint },
          actionOptions("act_spa_switch"),
        );
        expect(switchResult.success).toBe(true);
        const afterSwitch = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
        );
        expect(findByName(afterSwitch, "Enable alerts").attributes["aria-checked"]).toBe("true");

        const selectResult = await adapter.executeAction(
          { type: "select", fingerprint: plan.fingerprint, value: "Pro" },
          actionOptions("act_spa_select"),
        );
        expect(selectResult.success).toBe(true);
        const afterSelect = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
        );
        const selectedPlan = findByName(afterSelect, "Plan");
        expect(selectedPlan.attributes["aria-expanded"]).toBe("false");
        expect(selectedPlan.attributes["data-selected"]).toBe("Pro");

        const saveResult = await adapter.executeAction(
          { type: "click", fingerprint: findByName(afterSelect, "Save").fingerprint },
          actionOptions("act_spa_save"),
        );
        expect(saveResult.success).toBe(true);
        const afterSave = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
        );
        expect(findByName(afterSave, "Save").attributes["data-clicked"]).toBe("true");

        const tabResult = await adapter.executeAction(
          { type: "click", fingerprint: findByName(afterSave, "Billing").fingerprint },
          actionOptions("act_spa_tab"),
        );
        expect(tabResult.success).toBe(true);
        const afterTab = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
        );
        expect(findByName(afterTab, "Billing").attributes["aria-selected"]).toBe("true");
        expect(findByName(afterTab, "Overview").attributes["aria-selected"]).toBe("false");
        expect(findByName(afterTab, "Upgrade plan")).toBeDefined();
      } finally {
        await adapter?.disconnect();
        await liveClient?.close();
        await server.close();
      }
    },
    30_000,
  );
});

