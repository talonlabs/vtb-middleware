import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

function link(
  elementId: string,
  accessibleName: string,
  href: string,
  landmark: "header" | "nav" | "main" | "aside" | "footer",
  box: { x: number; y: number; width: number; height: number },
) {
  return element({
    elementId,
    accessibleName,
    role: "link",
    tagName: "a",
    href,
    landmark,
    attributes: { href },
    boundingBox: box,
  });
}

describe("identical href and landmark navigation", () => {
  it("treats same-name links with the same href as equivalent and prefers main over footer", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "HTML",
          normalized: "HTML",
          locale: "en",
          roleHint: "link",
          nameHint: "HTML",
          crossLingual: false,
        },
      }),
      snapshot([
        link("el_html_footer", "HTML", "https://example.test/docs/HTML", "footer", {
          x: 24,
          y: 680,
          width: 48,
          height: 20,
        }),
        link("el_html_main", "HTML", "https://example.test/docs/HTML", "main", {
          x: 80,
          y: 220,
          width: 48,
          height: 20,
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.failClosedReason).toBeNull();
    expect(envelope.selectedCandidate?.elementId).toBe("el_html_main");
  });

  it("prefers a primary nav link over a footer duplicate for non-destructive navigation", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "CSS",
          normalized: "CSS",
          locale: "en",
          roleHint: "link",
          nameHint: "CSS",
          crossLingual: false,
        },
      }),
      snapshot([
        link("el_css_footer", "CSS", "https://example.test/docs/CSS", "footer", {
          x: 24,
          y: 690,
          width: 40,
          height: 20,
        }),
        link("el_css_nav", "CSS", "https://example.test/docs/CSS-guide", "nav", {
          x: 40,
          y: 16,
          width: 40,
          height: 20,
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_css_nav");
  });

  it("prefers the in-viewport same-name navigation link over an offscreen duplicate", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Trace viewer",
          normalized: "Trace viewer",
          locale: "en",
          roleHint: "link",
          nameHint: "Trace viewer",
          crossLingual: false,
        },
      }),
      snapshot([
        link("el_trace_visible", "Trace viewer", "https://example.test/docs/trace-intro", "nav", {
          x: 20,
          y: 248,
          width: 120,
          height: 32,
        }),
        link("el_trace_offscreen", "Trace viewer", "https://example.test/docs/trace", "nav", {
          x: 20,
          y: 2372,
          width: 120,
          height: 32,
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_trace_visible");
  });

  it("still fail-closes duplicate destructive buttons even when landmarks differ", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Delete",
          normalized: "Delete",
          locale: "en",
          roleHint: "button",
          nameHint: "Delete",
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["destructive"],
        },
      }),
      snapshot([
        element({
          elementId: "el_delete_main",
          accessibleName: "Delete",
          landmark: "main",
        }),
        element({
          elementId: "el_delete_footer",
          accessibleName: "Delete",
          landmark: "footer",
          boundingBox: { x: 24, y: 680, width: 80, height: 32 },
        }),
      ]),
    );

    expect(envelope.decision).toBe("confirm");
    expect(envelope.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
  });

  it("still fail-closes duplicate state-mutating checkboxes with the same generic name", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Toggle Todo",
          normalized: "Toggle Todo",
          locale: "en",
          roleHint: "checkbox",
          nameHint: "Toggle Todo",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_toggle_1",
          accessibleName: "Toggle Todo",
          role: "checkbox",
          tagName: "input",
        }),
        element({
          elementId: "el_toggle_2",
          accessibleName: "Toggle Todo",
          role: "checkbox",
          tagName: "input",
          boundingBox: { x: 10, y: 80, width: 24, height: 24 },
        }),
      ]),
    );

    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
