import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

describe("short acronym and subtitle navigation matching", () => {
  it("matches a short acronym onto a uniquely named SVG link", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "SVG",
          normalized: "SVG",
          locale: "mixed",
          roleHint: "link",
          nameHint: "SVG",
          crossLingual: true,
        },
      }),
      snapshot([
        element({
          elementId: "el_html",
          accessibleName: "HTML",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/HTML",
        }),
        element({
          elementId: "el_svg",
          accessibleName: "SVG",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/SVG",
        }),
        element({
          elementId: "el_css",
          accessibleName: "CSS",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/CSS",
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_svg");
    expect(envelope.calibratedScore).toBeGreaterThanOrEqual(0.82);
  });

  it("matches a spoken subtitle query onto the short visible acronym label", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "HTML: Markup language",
          normalized: "HTML: Markup language",
          locale: "en",
          roleHint: "link",
          nameHint: "HTML: Markup language",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_html",
          accessibleName: "HTML",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/HTML",
          landmark: "main",
        }),
        element({
          elementId: "el_css",
          accessibleName: "CSS",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/CSS",
          landmark: "main",
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_html");
  });

  it("prefers an exact collapsed disclosure label over a weaker visible acronym duplicate", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "HTML: Markup language",
          normalized: "HTML: Markup language",
          locale: "en",
          roleHint: "link",
          nameHint: "HTML: Markup language",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_html_nav",
          accessibleName: "HTML",
          role: "button",
          landmark: "nav",
        }),
        element({
          elementId: "el_html_main",
          accessibleName: "HTML",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/HTML",
          landmark: "main",
        }),
        element({
          elementId: "el_html_menu",
          accessibleName: "HTML: Markup language",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/HTML",
          landmark: "nav",
          visible: false,
          attributes: {
            href: "/docs/HTML",
            "data-vtb-collapsed": "true",
            "data-vtb-disclosure": "#html-menu",
          },
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_html_menu");
  });

  it("matches a unique collapsed acronym that is absent from the visible snapshot", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "SVG",
          normalized: "SVG",
          locale: "mixed",
          roleHint: "link",
          nameHint: "SVG",
          crossLingual: true,
        },
      }),
      snapshot([
        element({
          elementId: "el_html",
          accessibleName: "HTML",
          role: "button",
          landmark: "nav",
        }),
        element({
          elementId: "el_svg",
          accessibleName: "SVG",
          role: "link",
          tagName: "a",
          href: "https://example.test/docs/SVG",
          visible: false,
          attributes: {
            href: "/docs/SVG",
            "data-vtb-collapsed": "true",
            "data-vtb-disclosure": "#html-menu",
          },
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_svg");
  });

  it("prefers a slash subtitle topic card over a long descriptive learning card", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Python",
          normalized: "Python",
          locale: "en",
          roleHint: "link",
          nameHint: "Python",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_python_learn",
          accessibleName: "\u3010\u5b66\u4e60 Python\u3011 Python3 is the mainstream version.",
          role: "link",
          tagName: "a",
          href: "https://example.test/python3/python-tutorial.html",
          landmark: "main",
        }),
        element({
          elementId: "el_python_card",
          accessibleName: "Python / Data Science",
          role: "link",
          tagName: "a",
          href: "https://example.test/python/python-tutorial.html",
          landmark: "main",
        }),
        element({
          elementId: "el_openai_python",
          accessibleName: "OpenAI Python SDK",
          role: "link",
          tagName: "a",
          href: "https://example.test/ai/openai-python.html",
          landmark: "main",
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_python_card");
    expect(envelope.calibratedScore).toBeGreaterThanOrEqual(0.82);
  });

  it("prefers the shortest unique HTML prefix label among example cards", () => {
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
        element({
          elementId: "el_html_charset",
          accessibleName: "HTML charset settings",
          role: "link",
          tagName: "a",
          href: "https://example.test/charsets/html-charsets.html",
          landmark: "main",
        }),
        element({
          elementId: "el_html_examples",
          accessibleName: "HTML examples",
          role: "link",
          tagName: "a",
          href: "https://example.test/html/html-examples.html",
          landmark: "main",
        }),
        element({
          elementId: "el_html_ascii",
          accessibleName: "HTML ASCII charset",
          role: "link",
          tagName: "a",
          href: "https://example.test/tags/html-ascii.html",
          landmark: "main",
        }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_html_examples");
  });
});
