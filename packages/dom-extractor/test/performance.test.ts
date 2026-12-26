import { describe, expect, it } from "vitest";
import { extractSnapshot } from "../src/index.ts";
import { syntheticTree } from "./helpers.ts";

describe("large DOM extraction performance", () => {
  it("extracts a 5,000 to 10,000 node tree within a tight budget", () => {
    const capture = syntheticTree(8000);
    expect(capture.domNodes.length).toBeGreaterThanOrEqual(5000);
    expect(capture.domNodes.length).toBeLessThanOrEqual(10000);

    const started = performance.now();
    const snapshot = extractSnapshot(capture);
    const elapsedMs = performance.now() - started;

    expect(snapshot.elements.length).toBeGreaterThan(100);
    expect(elapsedMs).toBeLessThan(250);
  });

  it("stays deterministic on the large synthetic tree", () => {
    const capture = syntheticTree(6000);
    const first = extractSnapshot(capture);
    const second = extractSnapshot(capture);
    expect(second.elements.map((element) => element.fingerprint)).toEqual(
      first.elements.map((element) => element.fingerprint),
    );
  });
});
