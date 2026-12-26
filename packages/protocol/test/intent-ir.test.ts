import { describe, expect, it } from "vitest";
import { parseIntentIR, safeParseIntentIR } from "../src/index.ts";
import { CROSS_LINGUAL_TARGET, MIXED_CLICK_SUBMIT } from "./fixtures/bilingual.ts";
import { languageFromFixture, validIntentIR } from "./fixtures/valid.ts";

describe("IntentIR contract", () => {
  it("accepts a normalized click intent", () => {
    const parsed = parseIntentIR(validIntentIR());
    expect(parsed.action).toBe("click");
    expect(parsed.target?.nameHint).toBe("Submit");
  });

  it("accepts a mixed-language intent with cross-lingual target metadata", () => {
    const payload = {
      ...validIntentIR(),
      language: languageFromFixture(MIXED_CLICK_SUBMIT),
      target: {
        raw: CROSS_LINGUAL_TARGET.queryFromChinese,
        normalized: CROSS_LINGUAL_TARGET.normalized,
        locale: "zh" as const,
        roleHint: "button",
        nameHint: "Submit",
        crossLingual: true,
      },
    };
    const parsed = parseIntentIR(payload);
    expect(parsed.target?.crossLingual).toBe(true);
    expect(parsed.language.locale).toBe("mixed");
  });

  it("rejects high-risk intents that skip confirmation", () => {
    const payload = {
      ...validIntentIR(),
      safety: {
        riskLevel: "high" as const,
        requiresConfirmation: false,
        reasons: ["destructive submit"],
      },
    };
    expect(safeParseIntentIR(payload).success).toBe(false);
  });

  it("rejects click intents without a target", () => {
    const payload = { ...validIntentIR(), target: null };
    expect(safeParseIntentIR(payload).success).toBe(false);
  });

  it("accepts navigate intents with a null target and url parameter", () => {
    const payload = {
      ...validIntentIR(),
      action: "navigate" as const,
      target: null,
      parameters: { url: "https://example.test/next" },
    };
    expect(parseIntentIR(payload).action).toBe("navigate");
  });
});
