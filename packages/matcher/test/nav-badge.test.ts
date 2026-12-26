import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { stripTrailingCounterBadge } from "../src/nav-label.ts";
import { element, intent, snapshot } from "./helpers.ts";

function click(raw: string) {
  return intent({
    target: {
      raw,
      normalized: raw,
      locale: "en",
      roleHint: "link",
      nameHint: raw,
      crossLingual: false,
    },
  });
}

function navLink(elementId: string, accessibleName: string, href: string) {
  return element({
    elementId,
    accessibleName,
    role: "link",
    tagName: "a",
    href,
    attributes: { href },
    landmark: "nav",
  });
}

describe("navigation counter badge stripping", () => {
  it("strips parenthetical, compact, and glued trailing counters", () => {
    expect(stripTrailingCounterBadge("Issues 25 (25)")).toBe("Issues");
    expect(stripTrailingCounterBadge("Issues 1.2k")).toBe("Issues");
    expect(stripTrailingCounterBadge("Pull requests 45")).toBe("Pull requests");
    expect(stripTrailingCounterBadge("Cart (2)")).toBe("Cart");
    expect(stripTrailingCounterBadge("Issues25 (25)")).toBe("Issues");
    expect(stripTrailingCounterBadge("Inbox 3.4M")).toBe("Inbox");
  });

  it("keeps ordinal item labels distinct", () => {
    expect(stripTrailingCounterBadge("Item 2")).toBe("Item 2");
    expect(stripTrailingCounterBadge("Item 3")).toBe("Item 3");
  });

  it("matches Issues against counted repository navigation labels", () => {
    const envelope = matchIntent(
      click("Issues"),
      snapshot([
        navLink("el_issues", "Issues 25 (25)", "https://example.test/issues"),
        navLink("el_pulls", "Pull requests 45", "https://example.test/pulls"),
        navLink("el_code", "Code", "https://example.test/code"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_issues");
  });

  it("matches Issues against compact k-suffix counters", () => {
    const envelope = matchIntent(
      click("Issues"),
      snapshot([
        navLink("el_issues", "Issues 1.2k", "https://example.test/issues"),
        navLink("el_pulls", "Pull requests 3.4M", "https://example.test/pulls"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_issues");
  });

  it("matches Cart against a parenthetical count badge", () => {
    const envelope = matchIntent(
      click("Cart"),
      snapshot([
        navLink("el_cart", "Cart (2)", "https://example.test/cart"),
        navLink("el_home", "Home", "https://example.test/"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_cart");
  });

  it("matches Pull requests against a trailing integer count", () => {
    const envelope = matchIntent(
      click("Pull requests"),
      snapshot([
        navLink("el_issues", "Issues 25 (25)", "https://example.test/issues"),
        navLink("el_pulls", "Pull requests 45", "https://example.test/pulls"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_pulls");
  });

  it("matches Issues against a glued count plus parenthetical badge", () => {
    const envelope = matchIntent(
      click("Issues"),
      snapshot([
        navLink("el_issues", "Issues25 (25)", "https://example.test/issues"),
        navLink("el_code", "Code", "https://example.test/code"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_issues");
  });

  it("does not collapse Item 2 and Item 3 into the same badge-stripped label", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Item 2",
          normalized: "Item 2",
          locale: "en",
          roleHint: "button",
          nameHint: "Item 2",
          crossLingual: false,
        },
      }),
      snapshot([
        element({ elementId: "el_item_2", accessibleName: "Item 2" }),
        element({ elementId: "el_item_3", accessibleName: "Item 3" }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_item_2");
  });
});
