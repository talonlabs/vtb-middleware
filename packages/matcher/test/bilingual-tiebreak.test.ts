import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

const ZH_QUERY = "\u67e5\u8be2";
const ZH_EMAIL = "\u90ae\u7bb1";
const ZH_SEARCH = "\u641c\u7d22";
const ZH_CHECKOUT = "\u7ed3\u8d26";

function typeIntent(raw: string, locale: "en" | "zh") {
  return intent({
    action: "type",
    target: {
      raw,
      normalized: raw,
      locale,
      roleHint: "textbox",
      nameHint: raw,
      crossLingual: locale !== "en",
    },
    parameters: { text: "laptops" },
    language: {
      locale,
      detectedLanguages: locale === "zh" ? ["zh"] : ["en"],
      codeSwitching: false,
      rawText: raw,
      normalizedText: raw,
    },
    safety: {
      riskLevel: "medium",
      requiresConfirmation: false,
      reasons: ["mutating action"],
    },
  });
}

function field(elementId: string, name: string, locale: "en" | "zh") {
  return element({
    elementId,
    accessibleName: name,
    text: name,
    role: "textbox",
    tagName: "input",
    languageHints: { accessibleNameLocale: locale, textLocale: locale },
  });
}

describe("bilingual same-meaning field tie-break", () => {
  const page = snapshot([
    field("el_query_en", "Query", "en"),
    field("el_query_zh", ZH_QUERY, "zh"),
    field("el_email_en", "Email", "en"),
    field("el_email_zh", ZH_EMAIL, "zh"),
    element({ elementId: "el_search_en", accessibleName: "Search" }),
    element({
      elementId: "el_search_zh",
      accessibleName: ZH_SEARCH,
      languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
    }),
  ]);

  it("prefers the English Query field for an explicit English hint", () => {
    const envelope = matchIntent(typeIntent("Query", "en"), page);
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_query_en");
    expect(envelope.candidates[0]?.score ?? 0).toBeGreaterThan(envelope.candidates[1]?.score ?? 1);
  });

  it("prefers the Chinese query field for an explicit Chinese hint", () => {
    const envelope = matchIntent(typeIntent(ZH_QUERY, "zh"), page);
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_query_zh");
  });

  it("prefers the English Email field over its Chinese sibling", () => {
    const envelope = matchIntent(typeIntent("Email", "en"), page);
    expect(envelope.selectedCandidate?.elementId).toBe("el_email_en");
    expect(envelope.decision).toBe("execute");
  });

  it("prefers the Chinese email field over its English sibling", () => {
    const envelope = matchIntent(typeIntent(ZH_EMAIL, "zh"), page);
    expect(envelope.selectedCandidate?.elementId).toBe("el_email_zh");
    expect(envelope.decision).toBe("execute");
  });

  it("still matches cross-lingually when only the other language exists", () => {
    const englishOnly = snapshot([
      field("el_query_en", "Query", "en"),
      field("el_email_en", "Email", "en"),
    ]);
    const envelope = matchIntent(typeIntent(ZH_QUERY, "zh"), englishOnly);
    expect(envelope.selectedCandidate?.elementId).toBe("el_query_en");
    expect(envelope.decision).toBe("execute");
  });

  it("keeps a translated checkout sibling below the weak runner-up threshold", () => {
    const bilingualCheckout = snapshot([
      element({ elementId: "el_checkout_en", accessibleName: "Checkout" }),
      element({
        elementId: "el_checkout_zh",
        accessibleName: ZH_CHECKOUT,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
      element({ elementId: "el_add_headphones", accessibleName: "Add Headphones" }),
    ]);
    const envelope = matchIntent(
      intent({
        target: {
          raw: ZH_CHECKOUT,
          normalized: ZH_CHECKOUT,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_CHECKOUT,
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      bilingualCheckout,
    );

    expect(envelope.decision).toBe("confirm");
    expect(envelope.selectedCandidate?.elementId).toBe("el_checkout_zh");
    expect(envelope.candidates[1]?.score ?? 1).toBeLessThan(0.3);
  });

  it("still fail-closes identical duplicate names", () => {
    const duplicates = snapshot([
      element({ elementId: "el_save_a", accessibleName: "Save" }),
      element({ elementId: "el_save_b", accessibleName: "Save" }),
    ]);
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
      duplicates,
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
