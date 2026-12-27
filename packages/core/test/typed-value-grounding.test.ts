import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type DOMSnapshot, type InteractiveElement } from "@talonlabs/protocol";
import { groundTypedValue } from "../src/index.ts";
import { clickSubmitIntent, submitCandidate } from "./helpers.ts";

function element(
  id: string,
  role: string,
  name: string,
  attributes: Record<string, string> = {},
  visible = true,
): InteractiveElement {
  return {
    elementId: id,
    fingerprint: "fp_" + id,
    role,
    accessibleName: name,
    text: role === "textbox" ? "" : name,
    tagName: role === "textbox" ? "input" : "a",
    attributes,
    boundingBox: { x: 0, y: 0, width: 40, height: 20 },
    visible,
    enabled: true,
    focused: false,
    duplicateName: { ambiguous: false, duplicateCount: 1, sharedAccessibleName: null, disambiguationKeys: [] },
  };
}

function ground(
  value: string,
  fieldLabel: string,
  others: InteractiveElement[] = [],
  attributes: Record<string, string> = {},
): unknown {
  const snapshot: DOMSnapshot = {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: "snap",
    sessionId: "sess",
    url: "https://example.test/",
    title: "Test",
    capturedAt: "2026-12-27T00:00:00.000Z",
    viewport: { width: 1280, height: 720 },
    elements: [element("field", "textbox", fieldLabel, attributes), ...others],
  };
  const intent = clickSubmitIntent({ action: "type", parameters: { text: value } });
  return groundTypedValue(intent, submitCandidate({ elementId: "field" }), snapshot).parameters.text;
}

describe("groundTypedValue", () => {
  it("restores an identifier from a unique visible page entry", () => {
    expect(ground("INV 7781", "Invoice Lookup", [element("a", "link", "INV-7781")])).toBe("INV-7781");
    expect(ground("tk3090", "Ticket Search", [element("a", "link", "Ticket TK-3090")])).toBe("TK-3090");
  });

  it("uses a format example declared by the target field", () => {
    expect(ground("XY 4567", "Reference", [], { placeholder: "e.g. AB-1234" })).toBe("XY-4567");
    expect(ground("XY456", "Reference", [], { placeholder: "e.g. AB-1234" })).toBe("XY456");
  });

  it("does not invent separators or change different characters", () => {
    expect(ground("INV7781", "Invoice Lookup")).toBe("INV7781");
    expect(ground("INV7782", "Invoice Lookup", [element("a", "link", "INV-7781")])).toBe("INV7782");
    expect(ground("INV7781", "Invoice Lookup", [element("a", "link", "INV-1111")])).toBe("INV7781");
    expect(
      ground("INV7781", "Invoice Lookup", [element("a", "link", "INV-7781", {}, false)]),
    ).toBe("INV7781");
  });

  it("restores compound search spelling from the page while preserving capitalization", () => {
    expect(ground("Sign up", "Help Search", [element("a", "link", "Signup")])).toBe("Signup");
    expect(ground("Sign up", "Help Search", [element("a", "link", "Signup"), element("b", "link", "Sign-up")])).toBe(
      "Signup",
    );
  });

  it("leaves ambiguous, free-form, and sensitive values unchanged", () => {
    expect(
      ground("sign up", "Help Search", [element("a", "link", "Signup"), element("b", "link", "Sign up")]),
    ).toBe("sign up");
    expect(ground("INV7781", "Notes", [element("a", "link", "INV-7781")])).toBe("INV7781");
    expect(ground("INV7781", "Search password", [element("a", "link", "INV-7781")])).toBe("INV7781");
    expect(ground("INV7781", "Account", [element("a", "link", "INV-7781")], { type: "password" })).toBe(
      "INV7781",
    );
  });
});
