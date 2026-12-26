import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import {
  EN_SEARCH,
  EN_SETTINGS,
  EN_SIGN_IN,
  EN_SUBMIT,
  MIXED_CLICK_SUBMIT,
  MIXED_SEARCH_BUTTON,
  ZH_LOGIN,
  ZH_SEARCH,
  ZH_SETTINGS,
  ZH_SUBMIT,
} from "./fixtures/bilingual.ts";
import { element, intent, snapshot } from "./helpers.ts";

function clickTarget(
  raw: string,
  locale: "en" | "zh" | "mixed",
  crossLingual: boolean,
) {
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
      detectedLanguages: locale === "mixed" ? ["zh", "en"] : locale === "zh" ? ["zh"] : ["en"],
      codeSwitching: locale === "mixed",
      rawText: raw,
      normalizedText: raw,
    },
  });
}

describe("cross-lingual and code-switching matching", () => {
  it("matches Chinese targets to English UI controls", () => {
    const page = snapshot([
      element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
      element({ elementId: "el_login", accessibleName: EN_SIGN_IN }),
      element({ elementId: "el_search", accessibleName: EN_SEARCH }),
      element({ elementId: "el_settings", accessibleName: EN_SETTINGS }),
    ]);

    const cases = [
      { query: ZH_SUBMIT, expected: "el_submit" },
      { query: ZH_LOGIN, expected: "el_login" },
      { query: ZH_SEARCH, expected: "el_search" },
      { query: ZH_SETTINGS, expected: "el_settings" },
    ] as const;

    for (const item of cases) {
      const envelope = matchIntent(clickTarget(item.query, "zh", true), page);
      expect(envelope.selectedCandidate?.elementId).toBe(item.expected);
      expect(envelope.decision).not.toBe("reject");
      expect(envelope.selectedCandidate?.crossLingual.strategy).toBe("translation");
    }
  });

  it("matches English targets to Chinese UI controls", () => {
    const page = snapshot([
      element({
        elementId: "el_submit_zh",
        accessibleName: ZH_SUBMIT,
        text: ZH_SUBMIT,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
      element({
        elementId: "el_login_zh",
        accessibleName: ZH_LOGIN,
        text: ZH_LOGIN,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
    ]);

    const submit = matchIntent(clickTarget(EN_SUBMIT, "en", true), page);
    expect(submit.selectedCandidate?.elementId).toBe("el_submit_zh");
    expect(submit.decision).not.toBe("reject");

    const login = matchIntent(clickTarget(EN_SIGN_IN, "en", true), page);
    expect(login.selectedCandidate?.elementId).toBe("el_login_zh");
  });

  it("matches code-switched targets that mix Chinese verbs and English labels", () => {
    const page = snapshot([
      element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
      element({ elementId: "el_search", accessibleName: EN_SEARCH }),
    ]);

    const mixedSubmit = matchIntent(clickTarget(MIXED_CLICK_SUBMIT, "mixed", true), page);
    expect(mixedSubmit.selectedCandidate?.elementId).toBe("el_submit");
    expect(mixedSubmit.decision).not.toBe("reject");

    const mixedSearch = matchIntent(clickTarget(MIXED_SEARCH_BUTTON, "mixed", true), page);
    expect(mixedSearch.selectedCandidate?.elementId).toBe("el_search");
  });
});
