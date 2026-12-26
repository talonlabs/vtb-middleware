import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { ZH_SEARCH } from "./fixtures/bilingual.ts";
import { element, intent, snapshot } from "./helpers.ts";

const ZH_SEARCH_WIKI = "\u641c\u7d22\u7ef4\u57fa\u767e\u79d1";

function typeSearch(raw = "Search") {
  return intent({
    action: "type",
    target: {
      raw,
      normalized: raw,
      locale: "en",
      roleHint: "textbox",
      nameHint: raw,
      crossLingual: false,
    },
    parameters: { text: "London" },
    language: {
      locale: "en",
      detectedLanguages: ["en"],
      codeSwitching: false,
      rawText: `type ${raw}`,
      normalizedText: `type ${raw}`,
    },
  });
}

describe("search and type input scoring", () => {
  it("executes the searchbox when Search... and Search: fields both match", () => {
    const envelope = matchIntent(
      typeSearch("Search"),
      snapshot([
        element({
          elementId: "el_search_text",
          accessibleName: "Search...",
          role: "textbox",
          tagName: "input",
          attributes: { type: "text", placeholder: "Search..." },
        }),
        element({
          elementId: "el_search_box",
          accessibleName: "Search:",
          role: "searchbox",
          tagName: "input",
          attributes: { type: "search" },
        }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.failClosedReason).toBeNull();
    expect(envelope.selectedCandidate?.elementId).toBe("el_search_box");
  });

  it("types into a contained Chinese search label instead of the search button", () => {
    const envelope = matchIntent(
      typeSearch("Search"),
      snapshot([
        element({
          elementId: "el_search_btn",
          accessibleName: ZH_SEARCH,
          role: "button",
          languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
        }),
        element({
          elementId: "el_search_box",
          accessibleName: ZH_SEARCH_WIKI,
          role: "searchbox",
          tagName: "input",
          attributes: { type: "search" },
          languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
        }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_search_box");
  });

  it("still fail-closes duplicate destructive buttons", () => {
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
      }),
      snapshot([
        element({ elementId: "el_delete_1", accessibleName: "Delete" }),
        element({ elementId: "el_delete_2", accessibleName: "Delete" }),
      ]),
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
