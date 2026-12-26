import { describe, expect, it } from "vitest";
import { detectLanguage, normalizeTranscript } from "../src/index.ts";
import {
  EN_CLICK_SUBMIT,
  MIXED_CLICK_SUBMIT,
  MIXED_TYPE_EMAIL,
  ZH_CLICK_LOGIN,
} from "./fixtures.ts";

describe("language detection", () => {
  it("detects English utterances", () => {
    const detected = detectLanguage(EN_CLICK_SUBMIT);
    expect(detected.locale).toBe("en");
    expect(detected.detectedLanguages).toEqual(["en"]);
    expect(detected.codeSwitching).toBe(false);
  });

  it("detects Chinese utterances", () => {
    const detected = detectLanguage(ZH_CLICK_LOGIN);
    expect(detected.locale).toBe("zh");
    expect(detected.detectedLanguages).toEqual(["zh"]);
    expect(detected.codeSwitching).toBe(false);
  });

  it("detects mixed code-switching utterances", () => {
    const mixed = detectLanguage(MIXED_CLICK_SUBMIT);
    expect(mixed.locale).toBe("mixed");
    expect(mixed.detectedLanguages).toEqual(["zh", "en"]);
    expect(mixed.codeSwitching).toBe(true);

    const typed = detectLanguage(MIXED_TYPE_EMAIL);
    expect(typed.locale).toBe("mixed");
    expect(typed.codeSwitching).toBe(true);
  });

  it("normalizes whitespace without dropping bilingual content", () => {
    expect(normalizeTranscript("  click   the Submit button  ")).toBe("click the Submit button");
    expect(normalizeTranscript(`  ${ZH_CLICK_LOGIN}  `)).toBe(ZH_CLICK_LOGIN);
    expect(normalizeTranscript(`  ${MIXED_CLICK_SUBMIT}  `)).toBe(MIXED_CLICK_SUBMIT);
  });
});
