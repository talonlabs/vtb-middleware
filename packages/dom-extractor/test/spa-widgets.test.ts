import { parseDOMSnapshot, type DOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { extractSnapshot } from "../src/index.ts";
import type { RawDomNode } from "../src/types.ts";
import { capture } from "./helpers.ts";

interface NodeOptions extends Partial<RawDomNode> {
  id?: string;
}

function node(nodeId: string, tagName: string, options: NodeOptions = {}): RawDomNode {
  const attributes: Record<string, string> = { ...(options.attributes ?? {}) };
  if (options.id) {
    attributes.id = options.id;
  }
  return {
    nodeId,
    tagName,
    parentId: options.parentId ?? "root",
    attributes,
    text: options.text ?? "",
    boundingBox:
      options.boundingBox ??
      (tagName === "label" || tagName === "span" || tagName === "div"
        ? { x: 0, y: 0, width: 200, height: 24 }
        : { x: 24, y: 24, width: 140, height: 32 }),
    visible: options.visible ?? true,
    enabled: options.enabled ?? true,
    focused: options.focused ?? false,
    ...options,
    ...(options.id ? { attributes: { ...attributes, id: options.id } } : { attributes }),
  };
}

function rootNode(): RawDomNode {
  return {
    nodeId: "root",
    parentId: null,
    tagName: "body",
    attributes: {},
    text: "",
    boundingBox: { x: 0, y: 0, width: 1280, height: 720 },
    visible: true,
    enabled: true,
  };
}

function namesById(snapshot: DOMSnapshot): Record<string, string> {
  return Object.fromEntries(
    snapshot.elements.map((element) => [element.attributes.id ?? element.elementId, element.accessibleName]),
  );
}

describe("SPA accessible name extraction", () => {
  it("resolves label for, wrapping labels, labelledby, multiple labels, and describedby fallbacks", () => {
    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          rootNode(),
          node("label_email_1", "label", { text: "Email", attributes: { for: "email" } }),
          node("label_email_2", "label", { text: "address", attributes: { for: "email" } }),
          node("email", "input", { id: "email", attributes: { type: "email" } }),
          node("phone_label_1", "label", { text: "Phone", attributes: { for: "phone" } }),
          node("phone_label_2", "label", { text: "Phone", attributes: { for: "phone" } }),
          node("phone", "input", { id: "phone", attributes: { type: "tel" } }),
          node("label_search", "label", {
            parentId: "root",
            text: "Search products",
          }),
          node("search", "input", {
            id: "search",
            parentId: "label_search",
            attributes: { type: "search" },
          }),
          node("tab_title", "span", { id: "tab-title", text: "Billing settings" }),
          node("tab", "button", {
            id: "tab-billing",
            attributes: { role: "tab", "aria-labelledby": "tab-title" },
          }),
          node("help_text", "span", { id: "help-text", text: "Maximum five seats" }),
          node("seats", "input", {
            id: "seats",
            attributes: { type: "number", "aria-describedby": "help-text" },
          }),
          node("label_message", "label", { text: "Message", attributes: { for: "message" } }),
          node("message", "textarea", { id: "message", text: "prefilled value" }),
        ],
      }),
    );

    parseDOMSnapshot(snapshot);
    const names = namesById(snapshot);
    expect(names.email).toBe("Email address");
    expect(names.phone).toBe("Phone");
    expect(names.search).toBe("Search products");
    expect(names["tab-billing"]).toBe("Billing settings");
    expect(names.seats).toBe("Maximum five seats");
    expect(names.message).toBe("Message");
  });

  it("ignores wrapper control values when composing wrapping-label names", () => {
    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          rootNode(),
          node("label_wrap", "label", {
            parentId: "root",
            text: "Quantity",
          }),
          node("quantity", "input", {
            id: "quantity",
            parentId: "label_wrap",
            attributes: { type: "number" },
            text: "12",
          }),
        ],
      }),
    );
    expect(namesById(snapshot).quantity).toBe("Quantity");
  });
});

describe("SPA roles and metadata", () => {
  it("extracts ARIA widget roles and preserves state attributes", () => {
    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          rootNode(),
          node("switch", "div", {
            id: "alerts",
            attributes: {
              role: "switch",
              "aria-checked": "true",
              "aria-label": "Enable alerts",
            },
          }),
          node("tab", "button", {
            id: "tab-billing",
            attributes: {
              role: "tab",
              "aria-selected": "false",
              "aria-label": "Billing",
            },
          }),
          node("combobox", "div", {
            id: "plan",
            attributes: {
              role: "combobox",
              "aria-expanded": "true",
              "aria-label": "Plan",
            },
          }),
          node("menuitem", "div", {
            id: "export",
            attributes: { role: "menuitem", "aria-label": "Export" },
          }),
          node("option", "div", {
            id: "opt-pro",
            attributes: {
              role: "option",
              "aria-selected": "true",
              "aria-label": "Pro",
            },
          }),
        ],
      }),
    );

    parseDOMSnapshot(snapshot);
    const byId = new Map(snapshot.elements.map((element) => [element.attributes.id, element]));
    expect(byId.get("alerts")?.role).toBe("switch");
    expect(byId.get("alerts")?.attributes["aria-checked"]).toBe("true");
    expect(byId.get("tab-billing")?.role).toBe("tab");
    expect(byId.get("tab-billing")?.attributes["aria-selected"]).toBe("false");
    expect(byId.get("plan")?.role).toBe("combobox");
    expect(byId.get("plan")?.attributes["aria-expanded"]).toBe("true");
    expect(byId.get("export")?.role).toBe("menuitem");
    expect(byId.get("opt-pro")?.role).toBe("option");
    expect(byId.get("opt-pro")?.attributes["aria-selected"]).toBe("true");
  });

  it("treats aria-disabled, disabled, and inherited disabling as non-executable", () => {
    const captureInput = capture({
      domNodes: [
        rootNode(),
        node("aria_disabled", "button", {
          id: "aria-disabled",
          text: "Delete",
          attributes: { "aria-disabled": "true" },
        }),
        node("disabled_attr", "button", {
          id: "disabled-attr",
          text: "Archive",
          attributes: { disabled: "" },
        }),
        node("group", "div", {
          id: "group",
          attributes: { "aria-disabled": "true" },
        }),
        node("child", "button", {
          id: "child",
          parentId: "group",
          text: "Nested action",
        }),
        node("enabled", "button", { id: "enabled", text: "Continue" }),
      ],
    });

    const defaultSnapshot = extractSnapshot(captureInput);
    expect(defaultSnapshot.elements.map((element) => element.accessibleName)).toEqual(["Continue"]);

    const included = extractSnapshot(captureInput, {
      includeDisabled: true,
      includeInvisible: true,
    });
    const enabledById = Object.fromEntries(
      included.elements.map((element) => [element.attributes.id, element.enabled]),
    );
    expect(enabledById["aria-disabled"]).toBe(false);
    expect(enabledById["disabled-attr"]).toBe(false);
    expect(enabledById.child).toBe(false);
    expect(enabledById.enabled).toBe(true);
  });
});

describe("SPA visibility filtering", () => {
  it("filters hidden, aria-hidden, inert, offscreen, and hidden-input controls", () => {
    const captureInput = capture({
      domNodes: [
        rootNode(),
        node("hidden_container", "div", {
          id: "hidden-container",
          attributes: { hidden: "" },
        }),
        node("hidden_child", "button", {
          id: "hidden-child",
          parentId: "hidden_container",
          text: "Hidden child",
        }),
        node("aria_container", "div", {
          id: "aria-container",
          attributes: { "aria-hidden": "true" },
        }),
        node("aria_child", "button", {
          id: "aria-child",
          parentId: "aria_container",
          text: "Aria hidden",
        }),
        node("inert_container", "section", {
          id: "inert-container",
          attributes: { inert: "" },
        }),
        node("inert_child", "button", {
          id: "inert-child",
          parentId: "inert_container",
          text: "Inert action",
        }),
        node("display_none", "div", {
          id: "display-none",
          attributes: { style: "display: none;" },
        }),
        node("display_child", "button", {
          id: "display-child",
          parentId: "display_none",
          text: "Display none",
        }),
        node("offscreen_style", "button", {
          id: "offscreen-style",
          text: "Offscreen style",
          attributes: { style: "position: absolute; left: -9999px;" },
        }),
        node("offscreen_box", "button", {
          id: "offscreen-box",
          text: "Offscreen box",
          boundingBox: { x: -9999, y: 10, width: 120, height: 32 },
        }),
        node("hidden_input", "input", {
          id: "hidden-input",
          attributes: { type: "hidden", role: "button" },
        }),
        node("visible", "button", { id: "visible", text: "Visible action" }),
      ],
    });

    const defaultSnapshot = extractSnapshot(captureInput);
    expect(defaultSnapshot.elements.map((element) => element.attributes.id)).toEqual(["visible"]);

    const included = extractSnapshot(captureInput, {
      includeInvisible: true,
      includeDisabled: true,
    });
    const byId = new Map(included.elements.map((element) => [element.attributes.id, element]));
    for (const excluded of [
      "hidden-child",
      "aria-child",
      "inert-child",
      "display-child",
      "offscreen-style",
      "offscreen-box",
    ]) {
      expect(byId.get(excluded)?.visible).toBe(false);
    }
    expect(byId.has("hidden-input")).toBe(false);
    expect(byId.get("inert-child")?.enabled).toBe(false);
    expect(byId.get("visible")?.visible).toBe(true);
    expect(byId.get("visible")?.enabled).toBe(true);
  });
});

describe("duplicate labels across SPA containers", () => {
  it("keeps container-specific disambiguation keys deterministic", () => {
    const captureInput = capture({
      domNodes: [
        rootNode(),
        node("row_1", "tr", {
          id: "row-1",
          attributes: { "data-row-label": "Header" },
        }),
        node("save_1", "button", {
          id: "save-1",
          parentId: "row_1",
          text: "Save",
        }),
        node("row_2", "tr", {
          id: "row-2",
          attributes: { "data-row-label": "Footer" },
        }),
        node("save_2", "button", {
          id: "save-2",
          parentId: "row_2",
          text: "Save",
        }),
        node("legacy_dialog", "div", {
          id: "legacy-dialog",
          attributes: { role: "dialog", "aria-hidden": "true" },
        }),
        node("legacy_save", "button", {
          id: "legacy-save",
          parentId: "legacy_dialog",
          text: "Apply",
        }),
        node("settings_dialog", "div", {
          id: "settings-dialog",
          attributes: { role: "dialog", "aria-label": "Settings" },
        }),
        node("active_apply", "button", {
          id: "active-apply",
          parentId: "settings_dialog",
          text: "Apply",
        }),
      ],
    });

    const first = extractSnapshot(captureInput);
    const second = extractSnapshot(captureInput);
    expect(second).toEqual(first);

    const saveButtons = first.elements.filter((element) => element.accessibleName === "Save");
    expect(saveButtons).toHaveLength(2);
    for (const button of saveButtons) {
      expect(button.duplicateName.ambiguous).toBe(true);
      expect(
        button.duplicateName.disambiguationKeys.some((key) => key.startsWith("container:tr#row-")),
      ).toBe(true);
      expect(
        button.duplicateName.disambiguationKeys.some((key) => key.startsWith("path:")),
      ).toBe(true);
    }
    expect(saveButtons[0]?.duplicateName.disambiguationKeys).not.toEqual(
      saveButtons[1]?.duplicateName.disambiguationKeys,
    );

    const applyButtons = first.elements.filter((element) => element.accessibleName === "Apply");
    expect(applyButtons).toHaveLength(1);
    expect(applyButtons[0]?.attributes.id).toBe("active-apply");
    expect(applyButtons[0]?.duplicateName.ambiguous).toBe(false);
    expect(applyButtons[0]?.duplicateName.duplicateCount).toBe(1);
  });

  it("never marks disabled duplicates as executable when included", () => {
    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          rootNode(),
          node("save_enabled", "button", { id: "save-enabled", text: "Save" }),
          node("save_disabled", "button", {
            id: "save-disabled",
            text: "Save",
            attributes: { "aria-disabled": "true" },
          }),
        ],
      }),
      { includeDisabled: true },
    );

    const enabled = snapshot.elements.find((element) => element.attributes.id === "save-enabled");
    const disabled = snapshot.elements.find((element) => element.attributes.id === "save-disabled");
    expect(enabled?.enabled).toBe(true);
    expect(disabled?.enabled).toBe(false);
    expect(enabled?.duplicateName.ambiguous).toBe(true);
    expect(disabled?.duplicateName.ambiguous).toBe(true);
  });
});
