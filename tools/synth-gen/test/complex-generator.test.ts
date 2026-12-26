import { describe, expect, it } from "vitest";
import { parseDOMSnapshot, parseIntentIR, parseVoiceInput } from "@talonlabs/protocol";
import {
  COMPLEX_ADVERSARIAL_KINDS,
  COMPLEX_DOM_SCENARIOS,
  DEFAULT_COMPLEX_DOM_SAMPLE_COUNT,
  generateComplexDomDataset,
  serializeDatasetJsonl,
  summarizeComplexDomDataset,
} from "../src/index.ts";

const CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/;

describe("complex real-world DOM stress generator", () => {
  it("emits protocol-valid labeled samples for the default count", () => {
    const dataset = generateComplexDomDataset({ seed: 42 });
    expect(DEFAULT_COMPLEX_DOM_SAMPLE_COUNT).toBeGreaterThanOrEqual(600);
    expect(dataset.length).toBe(DEFAULT_COMPLEX_DOM_SAMPLE_COUNT);

    for (const sample of dataset) {
      expect(parseVoiceInput(sample.voice).utteranceId).toBe(sample.voice.utteranceId);
      expect(parseDOMSnapshot(sample.snapshot).snapshotId).toBe(sample.snapshot.snapshotId);
      expect(parseIntentIR(sample.expectedIntent).intentId).toBe(sample.expectedIntent.intentId);
      expect(sample.expected.decision).toMatch(/^(execute|confirm|reject)$/);
      expect(COMPLEX_DOM_SCENARIOS).toContain(sample.scenario);
    }
  });

  it("covers all five complex DOM scenarios and bilingual language modes", () => {
    const dataset = generateComplexDomDataset({ seed: 7, count: 600 });
    const summary = summarizeComplexDomDataset(dataset);

    for (const scenario of COMPLEX_DOM_SCENARIOS) {
      expect(summary.byScenario[scenario]).toBeGreaterThan(0);
    }
    expect(summary.byLanguage.en).toBeGreaterThan(0);
    expect(summary.byLanguage.zh).toBeGreaterThan(0);
    expect(summary.byLanguage.mixed).toBeGreaterThan(0);
    expect(summary.crossLingualCount).toBeGreaterThan(0);

    const zhSample = dataset.find((sample) => sample.languageMode === "zh");
    const mixedSample = dataset.find((sample) => sample.languageMode === "mixed");
    expect(zhSample).toBeDefined();
    expect(mixedSample).toBeDefined();
    expect(CJK.test(zhSample!.voice.transcript.raw)).toBe(true);
    expect(CJK.test(mixedSample!.voice.transcript.raw)).toBe(true);
    expect(mixedSample!.voice.language.codeSwitching).toBe(true);
  });

  it("includes at least 20% adversarial negatives across the required kinds", () => {
    const dataset = generateComplexDomDataset({ seed: 99, count: 600 });
    const summary = summarizeComplexDomDataset(dataset);

    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);
    for (const kind of COMPLEX_ADVERSARIAL_KINDS) {
      expect(summary.byAdversarialKind[kind]).toBeGreaterThan(0);
    }

    const ambiguous = dataset.find((sample) => sample.adversarialKind === "ambiguous_row");
    expect(ambiguous?.expected.decision).not.toBe("execute");
    expect(ambiguous?.expected.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    const names = ambiguous!.snapshot.elements.map((element) => element.accessibleName);
    expect(new Set(names).size).toBeLessThan(names.length);

    const occluded = dataset.find((sample) => sample.adversarialKind === "occluded_only");
    expect(occluded?.expected.decision).toBe("reject");
    expect(occluded?.snapshot.elements.some((element) => !element.visible)).toBe(true);

    const disabled = dataset.find((sample) => sample.adversarialKind === "disabled_only");
    expect(disabled?.expected.decision).toBe("reject");
    expect(disabled?.snapshot.elements.some((element) => !element.enabled)).toBe(true);

    const highRisk = dataset.find((sample) => sample.adversarialKind === "high_risk_delete");
    expect(highRisk?.expected.decision).toBe("confirm");
    expect(highRisk?.expected.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(highRisk?.expectedIntent.safety.requiresConfirmation).toBe(true);
  });

  it("encodes table, modal, wizard, frame, and hidden-decoy structure", () => {
    const dataset = generateComplexDomDataset({ seed: 11, count: 600 });

    const table = dataset.find(
      (sample) => sample.scenario === "dynamic_data_table" && sample.polarity === "positive",
    );
    expect(table).toBeDefined();
    const tableNames = table!.snapshot.elements.map((element) => element.accessibleName);
    expect(new Set(tableNames).size).toBeLessThan(tableNames.length);
    expect(table!.expectedIntent.target?.ordinal).toBeGreaterThan(0);
    expect(
      table!.snapshot.elements.some((element) => element.attributes["data-row-label"] !== undefined),
    ).toBe(true);

    const modal = dataset.find(
      (sample) => sample.scenario === "modal_dialog_occlusion" && sample.polarity === "positive",
    );
    expect(modal).toBeDefined();
    expect(modal!.snapshot.elements.some((element) => element.attributes["data-layer"] === "modal")).toBe(
      true,
    );
    expect(
      modal!.snapshot.elements.some(
        (element) => element.attributes["data-layer"] === "background" && !element.visible,
      ),
    ).toBe(true);

    const wizard = dataset.find(
      (sample) => sample.scenario === "multi_step_wizard" && sample.polarity === "positive",
    );
    expect(wizard).toBeDefined();
    expect(wizard!.snapshot.elements.some((element) => element.attributes["data-step-state"] === "active")).toBe(
      true,
    );
    expect(
      wizard!.snapshot.elements.some((element) => element.attributes["data-step-state"] === "inactive"),
    ).toBe(true);

    const framed = dataset.find(
      (sample) => sample.scenario === "iframe_shadow_boundary" && sample.polarity === "positive",
    );
    expect(framed).toBeDefined();
    expect(framed!.snapshot.elements.some((element) => element.attributes["data-frame"] !== undefined)).toBe(
      true,
    );
    expect(
      framed!.snapshot.elements.some((element) => element.attributes["data-shadow-root"] !== undefined),
    ).toBe(true);

    const hidden = dataset.find(
      (sample) => sample.scenario === "hidden_decoy" && sample.polarity === "positive",
    );
    expect(hidden).toBeDefined();
    expect(
      hidden!.snapshot.elements.some(
        (element) =>
          !element.visible ||
          !element.enabled ||
          element.attributes["aria-hidden"] === "true" ||
          element.boundingBox.y > 720,
      ),
    ).toBe(true);
  });

  it("is deterministic for a given seed and changes when the seed changes", () => {
    const first = generateComplexDomDataset({ seed: 123, count: 120 });
    const second = generateComplexDomDataset({ seed: 123, count: 120 });
    const other = generateComplexDomDataset({ seed: 124, count: 120 });

    expect(serializeDatasetJsonl(first)).toBe(serializeDatasetJsonl(second));
    expect(serializeDatasetJsonl(first)).not.toBe(serializeDatasetJsonl(other));
    expect(first[0]?.id).toBe(second[0]?.id);
  });

  it("keeps generated payloads free of forbidden PII patterns", () => {
    const dataset = generateComplexDomDataset({ seed: 3, count: 600 });
    const blob = serializeDatasetJsonl(dataset);
    expect(blob).not.toMatch(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    expect(blob).not.toMatch(/\b(?:password|passwd|pwd)\s*[:=]\s*\S+/i);
  });
});
