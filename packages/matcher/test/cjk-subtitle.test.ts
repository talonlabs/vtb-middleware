import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { compareText } from "../src/similarity.ts";
import { element, intent, snapshot } from "./helpers.ts";

const HTML_ZH = "HTML\uff1a\u8d85\u6587\u672c\u6807\u8bb0\u8bed\u8a00";
const CSS_ZH = "CSS\uff1a\u6837\u5f0f\u8bed\u8a00";

function click(raw: string, roleHint = "link") {
  return intent({
    target: {
      raw,
      normalized: raw,
      locale: "en",
      roleHint,
      nameHint: raw,
      crossLingual: false,
    },
  });
}

function link(
  elementId: string,
  accessibleName: string,
  href: string,
  landmark: "header" | "nav" | "main" | "aside" | "footer",
) {
  return element({
    elementId,
    accessibleName,
    role: "link",
    tagName: "a",
    href,
    landmark,
    attributes: { href },
    languageHints: { accessibleNameLocale: "mixed", textLocale: "mixed" },
  });
}

describe("fullwidth CJK subtitle and locale href matching", () => {
  it("scores a short head against a fullwidth subtitle at a high normalized match", () => {
    const match = compareText("HTML", HTML_ZH);
    expect(match.score).toBeGreaterThanOrEqual(0.96);
    expect(compareText("HTML", "HTML: Markup language").score).toBeGreaterThanOrEqual(0.96);
    expect(compareText("Python", "Python / Data Science").score).toBeGreaterThanOrEqual(0.96);
  });

  it("matches HTML onto a unique fullwidth subtitle link", () => {
    const envelope = matchIntent(
      click("HTML"),
      snapshot([
        link("el_html", HTML_ZH, "https://example.test/docs/HTML", "main"),
        link("el_css", CSS_ZH, "https://example.test/docs/CSS", "main"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_html");
    expect(envelope.candidates[0]?.score ?? 0).toBeGreaterThanOrEqual(0.82);
  });

  it("treats CJK subtitle duplicates with the same href as equivalent navigation", () => {
    const envelope = matchIntent(
      click("HTML"),
      snapshot([
        link("el_html_footer", "HTML", "https://example.test/docs/HTML", "footer"),
        link("el_html_main", HTML_ZH, "https://example.test/docs/HTML", "main"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.failClosedReason).toBeNull();
    expect(envelope.selectedCandidate?.elementId).toBe("el_html_main");
  });

  it("prefers a destination link over a same-name disclosure button", () => {
    const envelope = matchIntent(
      click("HTML", "button"),
      snapshot([
        element({
          elementId: "el_html_btn",
          accessibleName: "HTML",
          role: "button",
          landmark: "nav",
        }),
        link("el_html_link", HTML_ZH, "https://example.test/docs/HTML", "main"),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_html_link");
  });

  it("prefers the href locale that matches the page URL locale", () => {
    const page = snapshot([
      link("el_html_en", "HTML", "https://example.test/en-US/docs/HTML", "nav"),
      link("el_html_zh", "HTML", "https://example.test/zh-CN/docs/HTML", "nav"),
    ]);
    page.url = "https://example.test/zh-CN/docs/CSS";
    page.pageLanguage = "zh";
    const envelope = matchIntent(click("HTML"), page);
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_html_zh");
  });

  it("still fail-closes same-name navigation links with non-equivalent hrefs", () => {
    const envelope = matchIntent(
      click("HTML"),
      snapshot([
        link("el_html_docs", "HTML", "https://example.test/docs/HTML", "nav"),
        link("el_html_guide", "HTML", "https://example.test/guide/HTML", "nav"),
      ]),
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
