import { parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { extractSnapshot } from "../src/index.ts";
import { axFor, buttonNode, capture } from "./helpers.ts";

describe("extractSnapshot", () => {
  it("emits a protocol-compliant snapshot of visible interactive elements", () => {
    const submit = buttonNode("submit", "Submit", {
      attributes: { id: "submit", type: "submit" },
    });
    const email: ReturnType<typeof buttonNode> = {
      nodeId: "email",
      parentId: "root",
      tagName: "input",
      attributes: { id: "email", type: "email", placeholder: "Email" },
      text: "",
      boundingBox: { x: 10, y: 64, width: 240, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    };

    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          {
            nodeId: "root",
            tagName: "form",
            attributes: {},
            visible: true,
            enabled: true,
          },
          submit,
          email,
        ],
        axNodes: [axFor(submit, "button"), axFor(email, "textbox")],
      }),
    );

    const parsed = parseDOMSnapshot(snapshot);
    expect(parsed.elements).toHaveLength(2);
    expect(parsed.elements.map((element) => element.accessibleName)).toEqual([
      "Submit",
      "Email",
    ]);
    expect(parsed.elements[0]?.role).toBe("button");
    expect(parsed.elements[1]?.role).toBe("textbox");
    expect(parsed.schemaVersion).toBe("1.0.0");
  });

  it("filters invisible, disabled, ignored, and non-interactive nodes", () => {
    const visible = buttonNode("ok", "OK");
    const hidden = buttonNode("hidden", "Hidden", { visible: false });
    const disabled = buttonNode("disabled", "Disabled", { enabled: false });
    const ariaHidden = buttonNode("aria", "Aria", {
      attributes: { id: "aria", "aria-hidden": "true" },
    });
    const noise: ReturnType<typeof buttonNode> = {
      nodeId: "copy",
      parentId: "root",
      tagName: "p",
      attributes: {},
      text: "Just text",
      boundingBox: { x: 0, y: 0, width: 100, height: 20 },
      visible: true,
      enabled: true,
    };

    const snapshot = extractSnapshot(
      capture({
        domNodes: [visible, hidden, disabled, ariaHidden, noise],
        axNodes: [
          axFor(visible),
          axFor(hidden),
          axFor(disabled),
          axFor(ariaHidden),
          { nodeId: "ax_copy", backendDomNodeId: "copy", role: "paragraph", name: "Just text" },
        ],
      }),
    );

    expect(snapshot.elements).toHaveLength(1);
    expect(snapshot.elements[0]?.accessibleName).toBe("OK");
  });

  it("computes accessible names from aria-label, labels, and placeholders", () => {
    const snapshot = extractSnapshot(
      capture({
        domNodes: [
          {
            nodeId: "label_user",
            tagName: "label",
            attributes: { for: "user" },
            text: "Username",
            visible: true,
          },
          {
            nodeId: "user",
            tagName: "input",
            attributes: { id: "user", type: "text" },
            text: "",
            boundingBox: { x: 8, y: 8, width: 180, height: 28 },
            visible: true,
            enabled: true,
          },
          {
            nodeId: "search",
            tagName: "input",
            attributes: { id: "search", type: "search", "aria-label": "Search" },
            text: "",
            boundingBox: { x: 8, y: 48, width: 180, height: 28 },
            visible: true,
            enabled: true,
          },
        ],
      }),
    );

    expect(snapshot.elements.map((element) => element.accessibleName)).toEqual([
      "Username",
      "Search",
    ]);
  });

  it("is deterministic for the same raw capture", () => {
    const submit = buttonNode("submit", "Submit");
    const input = capture({
      domNodes: [submit],
      axNodes: [axFor(submit)],
    });
    const first = extractSnapshot(input);
    const second = extractSnapshot(input);
    expect(second).toEqual(first);
    expect(first.elements[0]?.fingerprint).toMatch(/^fp_[0-9a-f]+$/);
  });
});
