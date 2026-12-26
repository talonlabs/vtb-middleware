import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

describe("high-risk confirmation gating", () => {
  it("requires confirm for high-risk intents even at high match confidence", () => {
    const envelope = matchIntent(
      intent({
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["destructive submit"],
        },
      }),
      snapshot([element({ elementId: "el_submit", accessibleName: "Submit" })]),
    );

    expect(envelope.calibratedScore).toBeGreaterThanOrEqual(envelope.thresholds.executeMin);
    expect(envelope.decision).toBe("confirm");
    expect(envelope.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(envelope.selectedCandidate?.elementId).toBe("el_submit");
  });

  it("requires confirm for critical payment-style intents", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Pay now",
          normalized: "Pay now",
          locale: "en",
          roleHint: "button",
          nameHint: "Pay now",
          crossLingual: false,
        },
        safety: {
          riskLevel: "critical",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      snapshot([element({ elementId: "el_pay", accessibleName: "Pay now" })]),
    );

    expect(envelope.decision).toBe("confirm");
    expect(envelope.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
  });
});
