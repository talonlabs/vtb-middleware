import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import {
  EN_APPLY_FILTERS,
  EN_COUNTRY,
  EN_DASHBOARD,
  EN_DEPARTMENT,
  EN_FILTER_STATUS,
  EN_FULL_NAME,
  EN_HELP,
  EN_HOME,
  EN_IN_STOCK,
  EN_NICKNAME,
  EN_PROFILE,
  EN_REPORTS,
  EN_RESET_FILTERS,
  EN_REVIEW_ORDER,
  EN_SORT_BY_NAME,
  EN_SORT_BY_PRICE,
  ZH_APPLY_FILTERS,
  ZH_COUNTRY,
  ZH_DASHBOARD,
  ZH_DEPARTMENT,
  ZH_FILTER_STATUS,
  ZH_FULL_NAME,
  ZH_HELP,
  ZH_HOME,
  ZH_IN_STOCK,
  ZH_NICKNAME,
  ZH_PROFILE,
  ZH_REPORTS,
  ZH_RESET_FILTERS,
  ZH_REVIEW_ORDER,
  ZH_SORT_BY_NAME,
  ZH_SORT_BY_PRICE,
} from "./fixtures/bilingual.ts";
import { element, intent, snapshot } from "./helpers.ts";

function clickTarget(raw: string, locale: "en" | "zh" | "mixed", crossLingual: boolean) {
  return intent({
    target: {
      raw,
      normalized: raw,
      locale,
      roleHint: "button",
      nameHint: raw,
      crossLingual,
    },
    language: {
      locale,
      detectedLanguages: locale === "zh" ? ["zh"] : locale === "mixed" ? ["zh", "en"] : ["en"],
      codeSwitching: locale === "mixed",
      rawText: raw,
      normalizedText: raw,
    },
  });
}

function zhElement(elementId: string, name: string) {
  return element({
    elementId,
    accessibleName: name,
    text: name,
    languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
  });
}

describe("cross-lingual UI label alignment", () => {
  it("matches English navigation labels onto Chinese controls", () => {
    const page = snapshot([
      zhElement("el_home", ZH_HOME),
      zhElement("el_help", ZH_HELP),
      zhElement("el_dashboard", ZH_DASHBOARD),
      zhElement("el_reports", ZH_REPORTS),
      zhElement("el_profile", ZH_PROFILE),
    ]);

    const cases = [
      { query: EN_HOME, expected: "el_home" },
      { query: EN_HELP, expected: "el_help" },
      { query: EN_DASHBOARD, expected: "el_dashboard" },
      { query: EN_REPORTS, expected: "el_reports" },
      { query: EN_PROFILE, expected: "el_profile" },
    ] as const;

    for (const item of cases) {
      const envelope = matchIntent(clickTarget(item.query, "en", true), page);
      expect(envelope.selectedCandidate?.elementId).toBe(item.expected);
      expect(envelope.decision).toBe("execute");
    }
  });

  it("matches Chinese form labels onto English controls", () => {
    const page = snapshot([
      element({ elementId: "el_name", accessibleName: EN_FULL_NAME, role: "textbox", tagName: "input" }),
      element({ elementId: "el_nick", accessibleName: EN_NICKNAME, role: "textbox", tagName: "input" }),
      element({ elementId: "el_country", accessibleName: EN_COUNTRY, role: "textbox", tagName: "input" }),
      element({
        elementId: "el_department",
        accessibleName: EN_DEPARTMENT,
        role: "textbox",
        tagName: "input",
      }),
    ]);

    const cases = [
      { query: ZH_FULL_NAME, expected: "el_name" },
      { query: ZH_NICKNAME, expected: "el_nick" },
      { query: ZH_COUNTRY, expected: "el_country" },
      { query: ZH_DEPARTMENT, expected: "el_department" },
    ] as const;

    for (const item of cases) {
      const envelope = matchIntent(
        intent({
          action: "type",
          target: {
            raw: item.query,
            normalized: item.query,
            locale: "zh",
            roleHint: "textbox",
            nameHint: item.query,
            crossLingual: true,
          },
        }),
        page,
      );
      expect(envelope.selectedCandidate?.elementId).toBe(item.expected);
      expect(envelope.decision).toBe("execute");
    }
  });

  it("aligns multi-word filter labels compositionally across languages", () => {
    const page = snapshot([
      zhElement("el_price", ZH_SORT_BY_PRICE),
      zhElement("el_name", ZH_SORT_BY_NAME),
      zhElement("el_status", ZH_FILTER_STATUS),
      zhElement("el_apply", ZH_APPLY_FILTERS),
      zhElement("el_reset", ZH_RESET_FILTERS),
      zhElement("el_stock", ZH_IN_STOCK),
    ]);

    const cases = [
      { query: EN_SORT_BY_PRICE, expected: "el_price" },
      { query: EN_SORT_BY_NAME, expected: "el_name" },
      { query: EN_FILTER_STATUS, expected: "el_status" },
      { query: EN_APPLY_FILTERS, expected: "el_apply" },
      { query: EN_RESET_FILTERS, expected: "el_reset" },
      { query: EN_IN_STOCK, expected: "el_stock" },
    ] as const;

    for (const item of cases) {
      const envelope = matchIntent(
        intent({
          action: "select",
          target: {
            raw: item.query,
            normalized: item.query,
            locale: "en",
            roleHint: "button",
            nameHint: item.query,
            crossLingual: true,
          },
        }),
        page,
      );
      expect(envelope.selectedCandidate?.elementId).toBe(item.expected);
      expect(envelope.decision).toBe("execute");
    }
  });

  it("does not confuse neighboring multi-word labels that share a verb", () => {
    const page = snapshot([
      element({ elementId: "el_price", accessibleName: EN_SORT_BY_PRICE }),
      element({ elementId: "el_name", accessibleName: EN_SORT_BY_NAME }),
      element({ elementId: "el_reset", accessibleName: EN_RESET_FILTERS }),
      element({ elementId: "el_apply", accessibleName: EN_APPLY_FILTERS }),
    ]);

    const price = matchIntent(clickTarget(ZH_SORT_BY_PRICE, "zh", true), page);
    expect(price.selectedCandidate?.elementId).toBe("el_price");
    expect(price.decision).toBe("execute");

    const reset = matchIntent(clickTarget(ZH_RESET_FILTERS, "zh", true), page);
    expect(reset.selectedCandidate?.elementId).toBe("el_reset");
    expect(reset.decision).toBe("execute");
  });

  it("matches review-order labels across languages", () => {
    const page = snapshot([
      element({ elementId: "el_review", accessibleName: EN_REVIEW_ORDER }),
      element({ elementId: "el_help", accessibleName: EN_HELP }),
    ]);
    const envelope = matchIntent(clickTarget(ZH_REVIEW_ORDER, "zh", true), page);
    expect(envelope.selectedCandidate?.elementId).toBe("el_review");
    expect(envelope.decision).toBe("execute");
  });
});
