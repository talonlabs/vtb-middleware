import { parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { extractSnapshot } from "../src/index.ts";
import { axFor, buttonNode, capture } from "./helpers.ts";

describe("duplicate accessible names", () => {
  it("annotates duplicate names so matching cannot silently guess", () => {
    const header = buttonNode("save-header", "Save", {
      boundingBox: { x: 24, y: 16, width: 80, height: 32 },
    });
    const footer = buttonNode("save-footer", "Save", {
      boundingBox: { x: 24, y: 640, width: 80, height: 32 },
    });
    const unique = buttonNode("submit", "Submit", {
      boundingBox: { x: 24, y: 80, width: 96, height: 32 },
    });

    const snapshot = extractSnapshot(
      capture({
        domNodes: [header, footer, unique],
        axNodes: [axFor(header), axFor(footer), axFor(unique)],
      }),
    );

    parseDOMSnapshot(snapshot);
    const saves = snapshot.elements.filter((element) => element.accessibleName === "Save");
    expect(saves).toHaveLength(2);
    for (const element of saves) {
      expect(element.duplicateName.ambiguous).toBe(true);
      expect(element.duplicateName.duplicateCount).toBe(2);
      expect(element.duplicateName.sharedAccessibleName).toBe("Save");
      expect(element.duplicateName.disambiguationKeys.length).toBeGreaterThan(0);
    }
    expect(saves[0]?.duplicateName.disambiguationKeys).not.toEqual(
      saves[1]?.duplicateName.disambiguationKeys,
    );

    const submit = snapshot.elements.find((element) => element.accessibleName === "Submit");
    expect(submit?.duplicateName.ambiguous).toBe(false);
    expect(submit?.duplicateName.duplicateCount).toBe(1);
  });

  it("keeps fingerprints unique even when names collide", () => {
    const first = buttonNode("save-a", "Save");
    const second = buttonNode("save-b", "Save");
    const snapshot = extractSnapshot(
      capture({
        domNodes: [first, second],
        axNodes: [axFor(first), axFor(second)],
      }),
    );
    const fingerprints = snapshot.elements.map((element) => element.fingerprint);
    expect(new Set(fingerprints).size).toBe(fingerprints.length);
  });
});
