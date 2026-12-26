import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { ZH_SAVE } from "./fixtures/bilingual.ts";
import { duplicateSaveSnapshot, intent } from "./helpers.ts";

const SAVE_QUERIES = [
  { raw: "Save", normalized: "Save", locale: "en" as const, crossLingual: false },
  { raw: "save", normalized: "save", locale: "en" as const, crossLingual: false },
  { raw: ZH_SAVE, normalized: ZH_SAVE, locale: "zh" as const, crossLingual: true },
];

describe("duplicate accessible name fail-closed policy", () => {
  it("never auto-executes duplicate names without a disambiguating margin", () => {
    const page = duplicateSaveSnapshot();
    let executeCount = 0;

    for (const query of SAVE_QUERIES) {
      const envelope = matchIntent(
        intent({
          target: {
            raw: query.raw,
            normalized: query.normalized,
            locale: query.locale,
            roleHint: "button",
            nameHint: query.normalized,
            crossLingual: query.crossLingual,
          },
          language: {
            locale: query.locale,
            detectedLanguages: query.locale === "zh" ? ["zh"] : ["en"],
            codeSwitching: false,
            rawText: query.raw,
            normalizedText: query.normalized,
          },
        }),
        page,
      );

      if (envelope.decision === "execute") {
        executeCount += 1;
      }
      expect(envelope.decision === "confirm" || envelope.decision === "reject").toBe(true);
      expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    }

    expect(executeCount).toBe(0);
  });

  it("allows a unique ordinal to disambiguate duplicate names when the margin is sufficient", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Save",
          normalized: "Save",
          locale: "en",
          roleHint: "button",
          nameHint: "Save",
          ordinal: 2,
          crossLingual: false,
        },
      }),
      duplicateSaveSnapshot(),
    );

    expect(envelope.failClosedReason).not.toBe("AMBIGUOUS_DUPLICATE_NAME");
    expect(envelope.selectedCandidate?.elementId).toBe("el_save_footer");
  });
});
