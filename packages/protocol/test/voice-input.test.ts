import { describe, expect, it } from "vitest";
import { parseVoiceInput, safeParseVoiceInput } from "../src/index.ts";
import { EN_CLICK_SUBMIT, MIXED_CLICK_SUBMIT, ZH_CLICK_LOGIN } from "./fixtures/bilingual.ts";
import { validVoiceInput } from "./fixtures/valid.ts";

describe("VoiceInput contract", () => {
  it("accepts a final English utterance", () => {
    const parsed = parseVoiceInput(validVoiceInput(EN_CLICK_SUBMIT));
    expect(parsed.kind).toBe("final");
    expect(parsed.locale).toBe("en");
    expect(parsed.transcript.raw).toBe(EN_CLICK_SUBMIT.raw);
  });

  it("accepts a streaming utterance with barge-in", () => {
    const payload = {
      ...validVoiceInput(EN_CLICK_SUBMIT),
      kind: "streaming" as const,
      bargeIn: { active: true, reason: "user_speech" as const },
    };
    expect(parseVoiceInput(payload).bargeIn.active).toBe(true);
  });

  it("rejects a missing schemaVersion", () => {
    const payload = { ...validVoiceInput(), schemaVersion: "0.9.0" };
    expect(safeParseVoiceInput(payload).success).toBe(false);
  });

  it("rejects locale mismatch against language metadata", () => {
    const payload = validVoiceInput(EN_CLICK_SUBMIT);
    payload.locale = "zh";
    expect(safeParseVoiceInput(payload).success).toBe(false);
  });

  it("rejects extra unknown fields", () => {
    const payload = { ...validVoiceInput(), unexpected: true };
    expect(safeParseVoiceInput(payload).success).toBe(false);
  });

  it("accepts Chinese and mixed bilingual fixtures", () => {
    expect(parseVoiceInput(validVoiceInput(ZH_CLICK_LOGIN)).locale).toBe("zh");
    const mixed = parseVoiceInput(validVoiceInput(MIXED_CLICK_SUBMIT));
    expect(mixed.locale).toBe("mixed");
    expect(mixed.language.codeSwitching).toBe(true);
    expect(mixed.transcript.raw).toBe(MIXED_CLICK_SUBMIT.raw);
    expect(mixed.transcript.normalized).toBe("click Submit");
  });
});
