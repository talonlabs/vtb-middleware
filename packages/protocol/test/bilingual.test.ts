import { describe, expect, it } from "vitest";
import { parseIntentIR, parseVoiceInput } from "../src/index.ts";
import {
  EN_CLICK_SUBMIT,
  MIXED_CLICK_SUBMIT,
  MIXED_TYPE_EMAIL,
  ZH_CLICK_LOGIN,
} from "./fixtures/bilingual.ts";
import { languageFromFixture, validIntentIR, validVoiceInput } from "./fixtures/valid.ts";

describe("bilingual and code-switching fixtures", () => {
  it("represents English, Chinese, and mixed utterances with raw and normalized text", () => {
    const english = parseVoiceInput(validVoiceInput(EN_CLICK_SUBMIT));
    const chinese = parseVoiceInput(validVoiceInput(ZH_CLICK_LOGIN));
    const mixed = parseVoiceInput(validVoiceInput(MIXED_CLICK_SUBMIT));

    expect(english.transcript.raw).not.toBe(english.transcript.normalized);
    expect(chinese.language.detectedLanguages).toEqual(["zh"]);
    expect(mixed.language.detectedLanguages).toEqual(["zh", "en"]);
    expect(mixed.language.codeSwitching).toBe(true);
  });

  it("keeps mixed type intents cross-lingually tagged", () => {
    const intent = parseIntentIR({
      ...validIntentIR(),
      action: "type",
      language: {
        locale: MIXED_TYPE_EMAIL.locale,
        detectedLanguages: [...MIXED_TYPE_EMAIL.detectedLanguages],
        codeSwitching: MIXED_TYPE_EMAIL.codeSwitching,
        rawText: MIXED_TYPE_EMAIL.raw,
        normalizedText: MIXED_TYPE_EMAIL.normalized,
      },
      target: {
        raw: "Email",
        normalized: "Email",
        locale: "en",
        roleHint: "textbox",
        nameHint: "Email",
        crossLingual: true,
      },
      parameters: { text: "hello" },
    });

    expect(intent.action).toBe("type");
    expect(intent.target?.crossLingual).toBe(true);
    expect(intent.parameters.text).toBe("hello");
  });
});
