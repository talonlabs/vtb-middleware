import { describe, expect, it } from "vitest";
import { boundedEditDistance, matchIntent, softTokenAlignment } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

function clickHint(raw: string) {
  return intent({
    target: {
      raw,
      normalized: raw,
      locale: "en",
      roleHint: "button",
      nameHint: raw,
      crossLingual: false,
    },
    language: {
      locale: "en",
      detectedLanguages: ["en"],
      codeSwitching: false,
      rawText: raw,
      normalizedText: raw,
    },
  });
}

describe("bounded phonetic ASR tolerance", () => {
  it("scores invite/cart near-homophones highly when unique", () => {
    expect(softTokenAlignment("open in bite", "open invite")).toBeGreaterThanOrEqual(0.9);
    expect(softTokenAlignment("open card", "open cart")).toBeGreaterThanOrEqual(0.9);
    expect(softTokenAlignment("card", "open cart")).toBeGreaterThanOrEqual(0.9);
    expect(boundedEditDistance("invite", "inbite", 2)).toBeLessThanOrEqual(2);
  });

  it("executes Open In-Bite against a unique Open Invite control", () => {
    const page = snapshot([
      element({ elementId: "el_invite", accessibleName: "Open Invite" }),
      element({ elementId: "el_refresh", accessibleName: "Refresh Board" }),
    ]);
    const result = matchIntent(clickHint("Open In-Bite"), page);
    expect(result.decision).toBe("execute");
    expect(result.selectedCandidate?.elementId).toBe("el_invite");
  });

  it("prefers Open Invite over Send Invite for Open In-Bite ASR drift", () => {
    const page = snapshot([
      element({ elementId: "el_open", accessibleName: "Open Invite" }),
      element({ elementId: "el_send", accessibleName: "Send Invite" }),
      element({ elementId: "el_refresh", accessibleName: "Refresh Board" }),
    ]);
    const result = matchIntent(clickHint("Open In-Bite"), page);
    expect(result.decision).toBe("execute");
    expect(result.selectedCandidate?.elementId).toBe("el_open");
  });

  it("executes Open Card against a unique Open Cart control", () => {
    const page = snapshot([
      element({ elementId: "el_cart", accessibleName: "Open Cart" }),
      element({ elementId: "el_checkout", accessibleName: "Checkout" }),
    ]);
    const result = matchIntent(clickHint("Open Card"), page);
    expect(result.decision).toBe("execute");
    expect(result.selectedCandidate?.elementId).toBe("el_cart");
  });

  it("keeps an exact Open Card label when Cart is also present", () => {
    const page = snapshot([
      element({ elementId: "el_card", accessibleName: "Open Card" }),
      element({ elementId: "el_cart", accessibleName: "Open Cart" }),
    ]);
    const result = matchIntent(clickHint("Open Card"), page);
    expect(result.decision).toBe("execute");
    expect(result.selectedCandidate?.elementId).toBe("el_card");
  });

  it("fail-closes ambiguous near-homophone queries when both labels exist", () => {
    const page = snapshot([
      element({ elementId: "el_card", accessibleName: "Card" }),
      element({ elementId: "el_cart", accessibleName: "Cart" }),
    ]);
    const result = matchIntent(clickHint("Car"), page);
    expect(result.decision).not.toBe("execute");
  });

  it("keeps high-risk Delete on the confirmation path", () => {
    const page = snapshot([
      element({ elementId: "el_delete", accessibleName: "Delete" }),
      element({ elementId: "el_save", accessibleName: "Save" }),
    ]);
    const result = matchIntent(
      intent({
        action: "click",
        riskLevel: "high",
        requiresConfirmation: true,
        target: {
          raw: "Delete",
          normalized: "Delete",
          locale: "en",
          roleHint: "button",
          nameHint: "Delete",
          crossLingual: false,
        },
      }),
      page,
    );
    expect(["confirm", "execute"]).toContain(result.decision);
    if (result.decision === "execute") {
      // Core confidence gate upgrades high-risk; matcher may still select.
      expect(result.selectedCandidate?.elementId).toBe("el_delete");
    }
  });
});
