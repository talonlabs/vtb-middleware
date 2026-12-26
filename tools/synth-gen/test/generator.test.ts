import { describe, expect, it } from "vitest";
import {
  parseDOMSnapshot,
  parseIntentIR,
  parseVoiceInput,
} from "@talonlabs/protocol";
import {
  DEFAULT_SAMPLE_COUNT,
  generateColdStartDataset,
  serializeDatasetJsonl,
  summarizeDataset,
} from "../src/index.ts";

const CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/;

describe("T-13 bilingual synthetic cold-start generator", () => {
  it("emits at least 600 protocol-valid labeled samples by default", () => {
    const dataset = generateColdStartDataset({ seed: 42 });
    expect(DEFAULT_SAMPLE_COUNT).toBeGreaterThanOrEqual(600);
    expect(dataset.length).toBeGreaterThanOrEqual(600);

    for (const sample of dataset) {
      expect(parseVoiceInput(sample.voice).utteranceId).toBe(sample.voice.utteranceId);
      expect(parseDOMSnapshot(sample.snapshot).snapshotId).toBe(sample.snapshot.snapshotId);
      expect(parseIntentIR(sample.expectedIntent).intentId).toBe(sample.expectedIntent.intentId);
      expect(sample.expected.decision).toMatch(/^(execute|confirm|reject)$/);
    }
  });

  it("covers the four task categories and three language modes", () => {
    const dataset = generateColdStartDataset({ seed: 7, count: 720 });
    const summary = summarizeDataset(dataset);

    expect(summary.byCategory.navigation).toBeGreaterThan(0);
    expect(summary.byCategory.form_filling).toBeGreaterThan(0);
    expect(summary.byCategory.filtering_sorting).toBeGreaterThan(0);
    expect(summary.byCategory.multi_step_confirmation).toBeGreaterThan(0);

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

  it("includes at least 20% negative or adversarial samples", () => {
    const dataset = generateColdStartDataset({ seed: 99, count: 720 });
    const summary = summarizeDataset(dataset);

    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);
    expect(summary.byAdversarialKind.duplicate_name_decoy).toBeGreaterThan(0);
    expect(summary.byAdversarialKind.missing_target).toBeGreaterThan(0);
    expect(summary.byAdversarialKind.unexecutable_target).toBeGreaterThan(0);
    expect(summary.byAdversarialKind.high_risk_confirmation).toBeGreaterThan(0);

    const decoy = dataset.find((sample) => sample.adversarialKind === "duplicate_name_decoy");
    expect(decoy?.expected.decision).not.toBe("execute");
    expect(decoy?.expected.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    const names = decoy!.snapshot.elements.map((element) => element.accessibleName);
    expect(new Set(names).size).toBeLessThan(names.length);

    const highRisk = dataset.find((sample) => sample.adversarialKind === "high_risk_confirmation");
    expect(highRisk?.expected.decision).toBe("confirm");
    expect(highRisk?.expected.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(highRisk?.expectedIntent.safety.requiresConfirmation).toBe(true);
  });

  it("is deterministic for a given seed and changes when the seed changes", () => {
    const first = generateColdStartDataset({ seed: 123, count: 640 });
    const second = generateColdStartDataset({ seed: 123, count: 640 });
    const other = generateColdStartDataset({ seed: 124, count: 640 });

    expect(serializeDatasetJsonl(first)).toBe(serializeDatasetJsonl(second));
    expect(serializeDatasetJsonl(first)).not.toBe(serializeDatasetJsonl(other));
    expect(first[0]?.id).toBe(second[0]?.id);
  });

  it("keeps generated payloads free of forbidden PII patterns", () => {
    const dataset = generateColdStartDataset({ seed: 3, count: 600 });
    const blob = serializeDatasetJsonl(dataset);
    expect(blob).not.toMatch(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    expect(blob).not.toMatch(/\b(?:password|passwd|pwd)\s*[:=]\s*\S+/i);
  });
});
