import { parseConfidenceEnvelope } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { duplicateSaveSnapshot, element, intent, snapshot } from "./helpers.ts";

describe("matchIntent", () => {
  it("executes a unique high-confidence English target", () => {
    const envelope = matchIntent(
      intent(),
      snapshot([
        element({ elementId: "el_submit", accessibleName: "Submit" }),
        element({ elementId: "el_cancel", accessibleName: "Cancel" }),
      ]),
    );

    parseConfidenceEnvelope(envelope);
    expect(envelope.decision).toBe("execute");
    expect(envelope.failClosedReason).toBeNull();
    expect(envelope.selectedCandidate?.elementId).toBe("el_submit");
    expect(envelope.calibratedScore).toBeGreaterThanOrEqual(envelope.thresholds.executeMin);
    expect(envelope.candidates[0]?.rank).toBe(1);
  });

  it("rejects when no candidate is plausible", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Teleport",
          normalized: "Teleport",
          locale: "en",
          crossLingual: false,
        },
      }),
      snapshot([element({ elementId: "el_submit", accessibleName: "Submit" })]),
    );

    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("LOW_CONFIDENCE");
  });

  it("returns top-k candidates with calibrated scores in [0, 1]", () => {
    const envelope = matchIntent(
      intent(),
      snapshot([
        element({ elementId: "el_submit", accessibleName: "Submit" }),
        element({ elementId: "el_save", accessibleName: "Save" }),
        element({ elementId: "el_search", accessibleName: "Search" }),
      ]),
      { topK: 2 },
    );

    expect(envelope.candidates).toHaveLength(2);
    for (const candidate of envelope.candidates) {
      expect(candidate.score).toBeGreaterThanOrEqual(0);
      expect(candidate.score).toBeLessThanOrEqual(1);
    }
  });

  it("does not execute duplicate Save buttons without disambiguation", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Save",
          normalized: "Save",
          locale: "en",
          roleHint: "button",
          nameHint: "Save",
          crossLingual: false,
        },
      }),
      duplicateSaveSnapshot(),
    );

    expect(envelope.decision).not.toBe("execute");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });

  it("executes page-level screenshot intents without a control target", () => {
    const envelope = matchIntent(
      intent({
        action: "screenshot",
        target: null,
      }),
      snapshot([element({ elementId: "el_submit", accessibleName: "Submit" })]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate).not.toBeNull();
  });
});
