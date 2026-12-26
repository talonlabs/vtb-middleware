import {
  AdapterError,
  type MockElement,
  type MockPage,
} from "@talonlabs/adapter-spi";
import { parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { AgentBrowserAdapter } from "../src/index.ts";
import type {
  AgentBrowserClient,
  AgentBrowserCommandResult,
  AgentBrowserRunOptions,
} from "../src/client.ts";
import {
  isAriaSelectFallbackFailure,
  isStaleAgentBrowserError,
  mapAgentBrowserFailure,
} from "../src/errors.ts";
import {
  buildSnapshotFromAgentBrowser,
  type AgentBrowserRef,
} from "../src/snapshot.ts";
import { createConformanceAgentBrowserClient } from "./fake-client.ts";

const SESSION = {
  sessionId: "sess_ab_spa",
  intentId: "intent_ab_spa",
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
      }),
      element("spa-opt-basic", "option", "Basic", {
        tagName: "div",
        attributes: { id: "spa-opt-basic", role: "option", "data-value": "Basic" },
      }),
      element("spa-opt-pro", "option", "Pro", {
        tagName: "div",
        attributes: { id: "spa-opt-pro", role: "option", "data-value": "Pro" },
      }),
      element("spa-save", "button", "Save"),
      element("spa-save-hidden", "button", "Save", {
        visible: false,
        attributes: { id: "spa-save-hidden", hidden: "" },
      }),
      element("spa-inert", "button", "Inert action", {
        attributes: { id: "spa-inert", inert: "" },
      }),
      element("spa-delete", "button", "Delete", {
        attributes: { id: "spa-delete", "aria-disabled": "true" },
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

interface ScriptedStage {
  refs: Record<string, AgentBrowserRef>;
  failClick?: { code: string; error: string };
}

class ScriptedAgentClient implements AgentBrowserClient {
  readonly commands: string[][] = [];
  readonly clicks: string[] = [];
  private stage = 0;

  constructor(private readonly stages: ScriptedStage[]) {}

  async run(
    args: string[],
    _options?: AgentBrowserRunOptions,
  ): Promise<AgentBrowserCommandResult> {
    this.commands.push([...args]);
    const current = this.stages[this.stage]!;
    const [command, ...rest] = args;
    if (command === "snapshot") {
      return {
        success: true,
        data: {
          refs: structuredClone(current.refs),
          url: "https://example.test/spa",
          title: "SPA Widgets",
          viewport: { width: 1280, height: 720 },
        },
      };
    }
    if (command === "click") {
      this.clicks.push(rest[0] ?? "");
      if (current.failClick) {
        const failure = current.failClick;
        this.stage = Math.min(this.stage + 1, this.stages.length - 1);
        return { success: false, code: failure.code, error: failure.error };
      }
      return { success: true, data: {} };
    }
    if (command === "get") {
      if (rest[0] === "url") {
        return { success: true, data: { url: "https://example.test/spa" } };
      }
      if (rest[0] === "title") {
        return { success: true, data: { title: "SPA Widgets" } };
      }
    }
    return { success: true, data: {} };
  }
}

describe("Agent Browser SPA/ARIA hardening", () => {
  it("captures ARIA widgets, state metadata, and derives visibility and enabled state", async () => {
    const adapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ page: spaPage() }),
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
    expect(byName.get("Pro")?.role).toBe("option");
    expect(byName.get("Delete")?.enabled).toBe(false);
    expect(byName.has("Inert action")).toBe(false);
    expect(snapshot.elements.filter((item) => item.accessibleName === "Save")).toHaveLength(1);
    await adapter.disconnect();
  });

  it("clicks ARIA tab and switch refs", async () => {
    const adapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ page: spaPage() }),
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
    expect(snapshot.elements.find((item) => item.focused)?.accessibleName).toBe("Enable alerts");
    await adapter.disconnect();
  });

  it("falls back to clicking a uniquely matched ARIA option for combobox select", async () => {
    const adapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ page: spaPage() }),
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
    const missingAdapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ page: missingPage }),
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
    const ambiguousAdapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ page: ambiguousPage }),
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

  it("never executes disabled or aria-disabled controls", async () => {
    const adapter = new AgentBrowserAdapter({
      client: createConformanceAgentBrowserClient({ page: spaPage() }),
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

  it("parses role, state, and hint metadata from text snapshots", () => {
    const first = buildSnapshotFromAgentBrowser({
      sessionId: SESSION.sessionId,
      snapshotId: "snap_text",
      includeHidden: false,
      data: {
        snapshot: [
          "Page: SPA",
          "URL: https://example.test/spa",
          '- tab "Billing" [ref=e1] hint="id:tab-billing; aria-selected:false"',
          '- switch "Enable alerts" [ref=e2] hint="id:alerts; aria-checked:true"',
          '- combobox "Plan" [ref=e3] hint="id:plan; aria-expanded:false"',
          '- option "Pro" [ref=e4] hint="id:opt-pro; data-value:Pro"',
          '- button "Save" [ref=e5] hint="id:save; aria-disabled:true"',
          '- button "Inert" [ref=e6] hint="id:inert; inert"',
        ].join("\n"),
      },
    });
    const snapshot = parseDOMSnapshot(first.snapshot);
    const byName = new Map(snapshot.elements.map((item) => [item.accessibleName, item]));
    expect(byName.get("Billing")?.role).toBe("tab");
    expect(byName.get("Billing")?.attributes["aria-selected"]).toBe("false");
    expect(byName.get("Enable alerts")?.attributes["aria-checked"]).toBe("true");
    expect(byName.get("Plan")?.attributes["aria-expanded"]).toBe("false");
    expect(byName.get("Pro")?.attributes["data-value"]).toBe("Pro");
    expect(byName.get("Save")?.enabled).toBe(false);
    expect(byName.has("Inert")).toBe(false);
    expect(snapshot.elements.map((item) => item.accessibleName)).not.toContain("Inert");

    const atFormat = buildSnapshotFromAgentBrowser({
      sessionId: SESSION.sessionId,
      snapshotId: "snap_at",
      includeHidden: false,
      data: {
        snapshot: ['@e1 [button] "Submit"', '@e2 [switch] "Alerts"'].join("\n"),
      },
    });
    expect(atFormat.snapshot.elements.map((item) => item.accessibleName)).toEqual([
      "Submit",
      "Alerts",
    ]);
    expect(atFormat.snapshot.elements[1]?.role).toBe("switch");
  });

  it("re-locates a stale ref when a stable identity matches uniquely", async () => {
    const client = new ScriptedAgentClient([
      {
        refs: {
          e1: {
            role: "button",
            name: "Save",
            fingerprint: "fp_run_1",
            attributes: { id: "spa-save" },
            visible: true,
            enabled: true,
          },
        },
        failClick: { code: "unknown_ref", error: "Unknown ref: @e1" },
      },
      {
        refs: {
          e2: {
            role: "button",
            name: "Save",
            fingerprint: "fp_run_2",
            attributes: { id: "spa-save" },
            visible: true,
            enabled: true,
          },
        },
      },
    ]);
    const adapter = new AgentBrowserAdapter({ client });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: "fp_run_1" },
      actionOptions("act_stale_ok"),
    );
    expect(result.success).toBe(true);
    expect(client.clicks).toEqual(["@e1", "@e2"]);
    await adapter.disconnect();
  });

  it("fails closed when stale re-locate resolves to a different element", async () => {
    const client = new ScriptedAgentClient([
      {
        refs: {
          e1: {
            role: "button",
            name: "Save",
            fingerprint: "fp_run_1",
            attributes: { id: "spa-save" },
            visible: true,
            enabled: true,
          },
        },
        failClick: { code: "unknown_ref", error: "Unknown ref: @e1" },
      },
      {
        refs: {
          e2: {
            role: "button",
            name: "Save draft",
            fingerprint: "fp_run_2",
            attributes: { id: "spa-save" },
            visible: true,
            enabled: true,
          },
        },
      },
    ]);
    const adapter = new AgentBrowserAdapter({ client });
    await adapter.connect({ sessionId: SESSION.sessionId });
    const result = await adapter.executeAction(
      { type: "click", fingerprint: "fp_run_1" },
      actionOptions("act_stale_changed"),
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("ELEMENT_NOT_FOUND");
    expect(result.errorMessage).toContain("different element");
    expect(client.clicks).toEqual(["@e1"]);
    await adapter.disconnect();
  });

  it("fails closed when stale re-locate is missing, ambiguous, or identity-free", async () => {
    const cases: Array<{
      name: string;
      stages: ScriptedStage[];
      message: string;
    }> = [
      {
        name: "missing",
        stages: [
          {
            refs: {
              e1: {
                role: "button",
                name: "Save",
                fingerprint: "fp_run_1",
                attributes: { id: "spa-save" },
              },
            },
            failClick: { code: "unknown_ref", error: "Unknown ref: @e1" },
          },
          { refs: {} },
        ],
        message: "could not be re-located",
      },
      {
        name: "ambiguous",
        stages: [
          {
            refs: {
              e1: {
                role: "button",
                name: "Save",
                fingerprint: "fp_run_1",
                attributes: { id: "spa-save" },
              },
            },
            failClick: { code: "unknown_ref", error: "Unknown ref: @e1" },
          },
          {
            refs: {
              e2: {
                role: "button",
                name: "Save",
                fingerprint: "fp_run_2",
                attributes: { id: "spa-save" },
              },
              e3: {
                role: "button",
                name: "Save",
                fingerprint: "fp_run_3",
                attributes: { id: "spa-save" },
              },
            },
          },
        ],
        message: "Ambiguous stale target",
      },
      {
        name: "identity-free",
        stages: [
          {
            refs: {
              e1: {
                role: "button",
                name: "Save",
                fingerprint: "fp_run_1",
              },
            },
            failClick: { code: "unknown_ref", error: "Unknown ref: @e1" },
          },
          {
            refs: {
              e2: {
                role: "button",
                name: "Save",
                fingerprint: "fp_run_2",
              },
            },
          },
        ],
        message: "could not be re-located",
      },
    ];

    for (const testCase of cases) {
      const client = new ScriptedAgentClient(testCase.stages);
      const adapter = new AgentBrowserAdapter({ client });
      await adapter.connect({ sessionId: SESSION.sessionId });
      const result = await adapter.executeAction(
        { type: "click", fingerprint: "fp_run_1" },
        actionOptions(`act_stale_${testCase.name}`),
      );
      expect(result.success).toBe(false);
      expect(result.errorCode).toBe("ELEMENT_NOT_FOUND");
      expect(result.errorMessage).toContain(testCase.message);
      expect(client.clicks).toEqual(["@e1"]);
      await adapter.disconnect();
    }
  });

  it("classifies stale refs, option failures, and disabled controls cleanly", () => {
    const stale = mapAgentBrowserFailure({
      success: false,
      code: "unknown_ref",
      error: "Unknown ref: e1",
    });
    expect(stale).toBeInstanceOf(AdapterError);
    expect(stale.code).toBe("ELEMENT_NOT_FOUND");
    expect(stale.retryable).toBe(true);
    expect(isStaleAgentBrowserError(stale)).toBe(true);

    expect(
      isAriaSelectFallbackFailure(
        { success: false, code: "option_not_found", error: "Option not found" },
        "combobox",
      ),
    ).toBe(true);
    expect(
      isAriaSelectFallbackFailure(
        { success: false, code: "option_not_found", error: "Option not found" },
        "button",
      ),
    ).toBe(false);
    const optionFailure = mapAgentBrowserFailure({
      success: false,
      code: "option_not_found",
      error: "Option not found",
    });
    expect(optionFailure.code).toBe("INVALID_ACTION");
    expect(isStaleAgentBrowserError(optionFailure)).toBe(false);

    expect(
      mapAgentBrowserFailure({
        success: false,
        code: "not_interactable",
        error: "Element is not interactable",
      }).code,
    ).toBe("ELEMENT_NOT_INTERACTABLE");
  });
});
