import { describe, expect, it } from "vitest";
import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";
import { SCHEMA_VERSION } from "@talonlabs/protocol";
import { cleanUtterance, parseCommand } from "../src/intent-normalizer.ts";
import { resolveBareTypeTarget } from "../src/select-target.ts";

const ZH_LOOKUP = "\u67e5\u4e00\u4e0b";
const ZH_SWAP = "\u6362\u6210";
const ZH_CLOSE = "\u5173\u6389";
const ZH_TYPE_IN = "\u5728";
const ZH_INSIDE = "\u91cc\u8f93\u5165";

function control(
  partial: Pick<InteractiveElement, "elementId" | "role" | "accessibleName"> & Partial<InteractiveElement>,
): InteractiveElement {
  return {
    fingerprint: `fp_${partial.elementId}`,
    text: partial.accessibleName,
    tagName: partial.role === "textbox" || partial.role === "searchbox" ? "input" : "button",
    attributes: { id: partial.elementId, ...(partial.attributes ?? {}) },
    boundingBox: { x: 8, y: 8, width: 160, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    duplicateName: {
      ambiguous: false,
      duplicateCount: 1,
      sharedAccessibleName: null,
      disambiguationKeys: [],
    },
    ...partial,
  };
}

function snapshot(elements: InteractiveElement[]): DOMSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: "snap_phase13a",
    sessionId: "sess_phase13a",
    url: "https://example.test",
    title: "Phase 13A",
    capturedAt: "2026-12-26T00:00:00.000Z",
    viewport: { width: 1280, height: 720 },
    elements,
  };
}

describe("Phase 13A parser and field resolution", () => {
  it("keeps Control in multi-word field labels instead of stripping it as a role noun", () => {
    const parsed = parseCommand(cleanUtterance("type cookie in Find Control"), "type cookie in Find Control");
    expect(parsed.action).toBe("type");
    expect(parsed.target?.toLowerCase()).toBe("find control");
    expect(parsed.value).toBe("cookie");
  });

  it("preserves spaces in colloquial Chinese combobox swaps", () => {
    const parsed = parseCommand(
      cleanUtterance(`Spend Limit${ZH_SWAP}Daily 2k`),
      `Spend Limit${ZH_SWAP}Daily 2k`,
    );
    expect(parsed.action).toBe("select");
    expect(parsed.target?.replace(/\s+/g, " ").toLowerCase()).toBe("spend limit");
    expect(parsed.value).toBe("Daily 2k");
  });

  it("parses concatenated Chinese lookup utterances as unresolved type commands", () => {
    const parsed = parseCommand(cleanUtterance(`${ZH_LOOKUP}roadmap`), `${ZH_LOOKUP}roadmap`);
    expect(parsed).toMatchObject({ action: "type", value: "roadmap", unresolvedSelect: true });
  });

  it("resolves lookup onto a unique find-labeled textbox when no Query field exists", () => {
    const resolved = resolveBareTypeTarget(
      snapshot([
        control({ elementId: "find-text", role: "textbox", accessibleName: "Find Text" }),
        control({
          elementId: "find-template",
          role: "searchbox",
          accessibleName: "Find Template",
          attributes: { type: "search" },
        }),
        control({
          elementId: "editor",
          role: "textbox",
          accessibleName: "Document Body",
          attributes: { contenteditable: "true" },
        }),
        control({
          elementId: "shadow-input",
          role: "textbox",
          accessibleName: "Embed Key",
          attributes: { "data-shadow-root": "vtb-widget" },
        }),
      ]),
      "Query",
    );
    expect(resolved.target).toBe("Find Text");
  });

  it("resolves lookup onto the unique primary textbox when labels are generic", () => {
    const resolved = resolveBareTypeTarget(
      snapshot([
        control({ elementId: "promo", role: "textbox", accessibleName: "Promo Code" }),
        control({
          elementId: "find-part",
          role: "searchbox",
          accessibleName: "Find Part",
          attributes: { type: "search" },
        }),
        control({
          elementId: "editor",
          role: "textbox",
          accessibleName: "Gift Message",
          attributes: { contenteditable: "true" },
        }),
        control({
          elementId: "shadow-input",
          role: "textbox",
          accessibleName: "Serial Tag",
          attributes: { "data-shadow-root": "vtb-widget" },
        }),
      ]),
      "Query",
    );
    expect(resolved.target).toBe("Promo Code");
  });

  it("targets the dialog close control instead of a bare Close label", () => {
    const parsed = parseCommand(cleanUtterance(`${ZH_CLOSE} dialog`), `${ZH_CLOSE} dialog`);
    expect(parsed.action).toBe("click");
    expect(parsed.target?.toLowerCase()).toContain("dialog");
  });

  it("still parses Chinese editor dictation with spaced values", () => {
    const utterance = `${ZH_TYPE_IN}Change Ticket${ZH_INSIDE}Drain node 4`;
    expect(parseCommand(cleanUtterance(utterance), utterance)).toMatchObject({
      action: "type",
      target: "Change Ticket",
      value: "Drain node 4",
    });
  });
});
