import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import {
  EN_HOME,
  EN_SEARCH,
  EN_SUBMIT,
  MIXED_CLICK_HOME,
  MIXED_CLICK_SUBMIT_COMPACT,
  MIXED_TAP_SUBMIT,
  ZH_HOME,
  ZH_SUBMIT,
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
      detectedLanguages: locale === "mixed" ? ["zh", "en"] : locale === "zh" ? ["zh"] : ["en"],
      codeSwitching: locale === "mixed",
      rawText: raw,
      normalizedText: raw,
    },
  });
}

describe("code-switching tokenization and matching", () => {
  it("splits compact Latin+CJK queries such as click+submit", () => {
    const page = snapshot([
      element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
      element({ elementId: "el_search", accessibleName: EN_SEARCH }),
    ]);

    const envelope = matchIntent(clickTarget(MIXED_CLICK_SUBMIT_COMPACT, "mixed", true), page);
    expect(envelope.selectedCandidate?.elementId).toBe("el_submit");
    expect(envelope.decision).toBe("execute");
  });

  it("splits compact CJK verb + Latin label queries such as tap+submit", () => {
    const page = snapshot([
      element({
        elementId: "el_submit_zh",
        accessibleName: ZH_SUBMIT,
        text: ZH_SUBMIT,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
      element({
        elementId: "el_home_zh",
        accessibleName: ZH_HOME,
        text: ZH_HOME,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
    ]);

    const envelope = matchIntent(clickTarget(MIXED_TAP_SUBMIT, "mixed", true), page);
    expect(envelope.selectedCandidate?.elementId).toBe("el_submit_zh");
    expect(envelope.decision).not.toBe("reject");
  });

  it("matches a Chinese verb plus English label to the English control", () => {
    const page = snapshot([
      element({ elementId: "el_home", accessibleName: EN_HOME }),
      element({ elementId: "el_search", accessibleName: EN_SEARCH }),
    ]);

    const envelope = matchIntent(clickTarget(MIXED_CLICK_HOME, "mixed", false), page);
    expect(envelope.selectedCandidate?.elementId).toBe("el_home");
    expect(envelope.decision).toBe("execute");
  });
});
