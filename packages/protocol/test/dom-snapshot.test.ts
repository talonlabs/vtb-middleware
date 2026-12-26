import { describe, expect, it } from "vitest";
import { parseDOMSnapshot, safeParseDOMSnapshot } from "../src/index.ts";
import { uniqueElement, validDOMSnapshot } from "./fixtures/valid.ts";

describe("DOMSnapshot and InteractiveElement contracts", () => {
  it("accepts a snapshot with a unique accessible name", () => {
    const parsed = parseDOMSnapshot(validDOMSnapshot());
    expect(parsed.elements).toHaveLength(1);
    expect(parsed.elements[0]?.fingerprint).toBe("fp_submit_v1");
  });

  it("accepts duplicate accessible names when ambiguity hints are present", () => {
    const snapshot = validDOMSnapshot();
    snapshot.elements = [
      uniqueElement({
        elementId: "el_save_1",
        fingerprint: "fp_save_1",
        accessibleName: "Save",
        duplicateName: {
          ambiguous: true,
          duplicateCount: 2,
          sharedAccessibleName: "Save",
          disambiguationKeys: ["form-header"],
        },
      }),
      uniqueElement({
        elementId: "el_save_2",
        fingerprint: "fp_save_2",
        accessibleName: "Save",
        boundingBox: { x: 10, y: 80, width: 80, height: 32 },
        duplicateName: {
          ambiguous: true,
          duplicateCount: 2,
          sharedAccessibleName: "Save",
          disambiguationKeys: ["form-footer"],
        },
      }),
    ];
    expect(parseDOMSnapshot(snapshot).elements).toHaveLength(2);
  });

  it("rejects duplicate accessible names without ambiguity hints", () => {
    const snapshot = validDOMSnapshot();
    snapshot.elements = [
      uniqueElement({
        elementId: "el_save_1",
        fingerprint: "fp_save_1",
        accessibleName: "Save",
      }),
      uniqueElement({
        elementId: "el_save_2",
        fingerprint: "fp_save_2",
        accessibleName: "Save",
      }),
    ];
    expect(safeParseDOMSnapshot(snapshot).success).toBe(false);
  });

  it("rejects duplicate fingerprints", () => {
    const snapshot = validDOMSnapshot();
    snapshot.elements = [
      uniqueElement(),
      uniqueElement({ elementId: "el_other", accessibleName: "Cancel" }),
    ];
    expect(safeParseDOMSnapshot(snapshot).success).toBe(false);
  });

  it("accepts optional resolved href and landmark region fields", () => {
    const snapshot = validDOMSnapshot();
    snapshot.elements = [
      uniqueElement({
        href: "https://example.test/docs/HTML",
        landmark: "main",
      }),
    ];
    const parsed = parseDOMSnapshot(snapshot);
    expect(parsed.elements[0]?.href).toBe("https://example.test/docs/HTML");
    expect(parsed.elements[0]?.landmark).toBe("main");
  });

  it("rejects a negative bounding box size", () => {
    const snapshot = validDOMSnapshot();
    snapshot.elements = [
      uniqueElement({ boundingBox: { x: 0, y: 0, width: -1, height: 10 } }),
    ];
    expect(safeParseDOMSnapshot(snapshot).success).toBe(false);
  });
});
