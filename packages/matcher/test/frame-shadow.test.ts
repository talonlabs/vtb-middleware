import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

const ZH_PAY = "\u7acb\u5373\u652f\u4ed8";

function framedPage() {
  return snapshot([
    element({
      elementId: "el_parent_pay",
      accessibleName: "Pay Now Later",
      attributes: {
        id: "parent-pay",
        "data-frame": "top",
        "data-scope": "frame:top",
      },
    }),
    element({
      elementId: "el_iframe_decoy",
      accessibleName: "Pay Now",
      visible: false,
      attributes: {
        id: "iframe-decoy",
        "data-frame": "ads-iframe",
        "data-scope": "frame:ads-iframe",
      },
    }),
    element({
      elementId: "el_shadow_pay",
      accessibleName: "Pay Now",
      attributes: {
        id: "shadow-pay",
        "data-frame": "checkout-iframe",
        "data-shadow-root": "payment-widget",
        "data-scope": "frame:checkout-iframe|shadow:payment-widget",
      },
    }),
    element({
      elementId: "el_shadow_cancel",
      accessibleName: "Cancel",
      attributes: {
        id: "shadow-cancel",
        "data-frame": "checkout-iframe",
        "data-shadow-root": "payment-widget",
        "data-scope": "frame:checkout-iframe|shadow:payment-widget",
      },
    }),
  ]);
}

describe("iframe and shadow boundary matching", () => {
  it("prefers the exact Pay Now control over a longer parent decoy", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Pay Now",
          normalized: "Pay Now",
          locale: "en",
          roleHint: "button",
          nameHint: "Pay Now",
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      framedPage(),
    );
    expect(envelope.selectedCandidate?.elementId).toBe("el_shadow_pay");
    expect(envelope.decision).toBe("confirm");
  });

  it("keeps a cross-lingual pay query on the exact nested control", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: ZH_PAY,
          normalized: ZH_PAY,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_PAY,
          crossLingual: true,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      framedPage(),
    );
    expect(envelope.selectedCandidate?.elementId).toBe("el_shadow_pay");
    expect(envelope.decision).toBe("confirm");
  });

  it("honors an explicit iframe and shadow hint", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Pay Now checkout-iframe payment-widget",
          normalized: "Pay Now",
          locale: "en",
          roleHint: "button",
          nameHint: "Pay Now iframe checkout-iframe shadow payment-widget",
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      snapshot([
        element({
          elementId: "el_other_frame_pay",
          accessibleName: "Pay Now",
          attributes: {
            id: "other-pay",
            "data-frame": "ads-iframe",
            "data-scope": "frame:ads-iframe",
          },
        }),
        element({
          elementId: "el_shadow_pay",
          accessibleName: "Pay Now",
          attributes: {
            id: "shadow-pay",
            "data-frame": "checkout-iframe",
            "data-shadow-root": "payment-widget",
            "data-scope": "frame:checkout-iframe|shadow:payment-widget",
          },
        }),
      ]),
    );
    expect(envelope.selectedCandidate?.elementId).toBe("el_shadow_pay");
  });
});
