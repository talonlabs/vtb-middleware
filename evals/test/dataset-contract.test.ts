import { describe, expect, it } from "vitest";
import { generateColdStartDataset, summarizeDataset } from "../../tools/synth-gen/src/index.ts";

describe("eval dataset contract", () => {
  it("meets the cold-start coverage gates used by the harness", () => {
    const dataset = generateColdStartDataset({ seed: 2026 });
    const summary = summarizeDataset(dataset);

    expect(dataset.length).toBeGreaterThanOrEqual(600);
    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);
    expect(summary.byLanguage.en).toBeGreaterThan(0);
    expect(summary.byLanguage.zh).toBeGreaterThan(0);
    expect(summary.byLanguage.mixed).toBeGreaterThan(0);
    expect(summary.crossLingualCount).toBeGreaterThan(0);
    expect(Object.keys(summary.byCategory)).toEqual(
      expect.arrayContaining([
        "navigation",
        "form_filling",
        "filtering_sorting",
        "multi_step_confirmation",
      ]),
    );
  });
});
