import { describe, expect, it } from "vitest";
import { parseDOMSnapshot, parseIntentIR, parseVoiceInput } from "@talonlabs/protocol";
import {
  ASR_ADVERSARIAL_KINDS,
  ASR_NOISE_CATEGORIES,
  DEFAULT_ASR_STRESS_SAMPLE_COUNT,
  generateAsrStressDataset,
  serializeDatasetJsonl,
  summarizeAsrStressDataset,
} from "../src/index.ts";

const CJK = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const PUNCT_OR_SPACE = /[^\p{L}\p{N}]/u;
const FILLER = /\b(um|uh|er|hmm|wait|like)\b|\u90a3\u4e2a|\u55ef|\u5443/i;

describe("messy ASR and colloquial paraphrase stress generator", () => {
  it("emits 1,000 protocol-valid labeled samples by default", () => {
    const dataset = generateAsrStressDataset({ seed: 42 });
    expect(DEFAULT_ASR_STRESS_SAMPLE_COUNT).toBe(1000);
    expect(dataset.length).toBe(1000);

    for (const sample of dataset) {
      expect(parseVoiceInput(sample.voice).utteranceId).toBe(sample.voice.utteranceId);
      expect(parseDOMSnapshot(sample.snapshot).snapshotId).toBe(sample.snapshot.snapshotId);
      expect(parseIntentIR(sample.expectedIntent).intentId).toBe(sample.expectedIntent.intentId);
      expect(sample.expected.decision).toMatch(/^(execute|confirm|reject)$/);
      expect(ASR_NOISE_CATEGORIES).toContain(sample.noiseCategory);
      expect(sample.expectedIntent.target?.nameHint?.length).toBeGreaterThan(0);
    }
  });

  it("covers all five noise categories and bilingual language modes", () => {
    const dataset = generateAsrStressDataset({ seed: 7, count: 1000 });
    const summary = summarizeAsrStressDataset(dataset);

    for (const category of ASR_NOISE_CATEGORIES) {
      expect(summary.byNoiseCategory[category]).toBeGreaterThan(0);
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

  it("injects punctuation, paraphrases, fillers, and code-switching into target hints", () => {
    const dataset = generateAsrStressDataset({ seed: 11, count: 1000 });

    const punctuation = dataset.find(
      (sample) => sample.noiseCategory === "asr_punctuation_whitespace" && sample.polarity === "positive",
    );
    expect(punctuation).toBeDefined();
    expect(PUNCT_OR_SPACE.test(punctuation!.expectedIntent.target?.nameHint ?? "")).toBe(true);

    const paraphrase = dataset.find(
      (sample) => sample.noiseCategory === "colloquial_paraphrase" && sample.polarity === "positive",
    );
    expect(paraphrase).toBeDefined();
    const paraphraseHint = paraphrase!.expectedIntent.target?.nameHint ?? "";
    const paraphraseLabel =
      paraphrase!.snapshot.elements.find((element) => element.elementId === paraphrase!.expected.targetElementId)
        ?.accessibleName ?? "";
    expect(paraphraseHint.toLowerCase()).not.toBe(paraphraseLabel.toLowerCase());

    const filler = dataset.find(
      (sample) => sample.noiseCategory === "hesitation_filler" && sample.polarity === "positive",
    );
    expect(filler).toBeDefined();
    expect(FILLER.test(filler!.expectedIntent.target?.nameHint ?? "")).toBe(true);

    const switched = dataset.find((sample) => sample.noiseCategory === "code_switching_cross_lingual");
    expect(switched).toBeDefined();
    expect(switched!.crossLingual || switched!.languageMode === "mixed").toBe(true);
    const switchedHint = switched!.expectedIntent.target?.nameHint ?? "";
    expect(CJK.test(switchedHint) && /[A-Za-z]/.test(switchedHint)).toBe(true);
  });

  it("includes at least 20% adversarial negatives across the required kinds", () => {
    const dataset = generateAsrStressDataset({ seed: 99, count: 1000 });
    const summary = summarizeAsrStressDataset(dataset);

    expect(summary.negativeRatio).toBeGreaterThanOrEqual(0.2);
    expect(summary.byNoiseCategory.adversarial_negative).toBeGreaterThanOrEqual(200);
    for (const kind of ASR_ADVERSARIAL_KINDS) {
      expect(summary.byAdversarialKind[kind]).toBeGreaterThan(0);
    }

    const missing = dataset.find((sample) => sample.adversarialKind === "missing_target");
    expect(missing?.expected.decision).toBe("reject");
    expect(missing?.expected.failClosedReason).toBe("NO_CANDIDATE");

    const decoy = dataset.find((sample) => sample.adversarialKind === "duplicate_name_decoy");
    expect(decoy?.expected.decision).not.toBe("execute");
    expect(decoy?.expected.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    const names = decoy!.snapshot.elements.map((element) => element.accessibleName);
    expect(new Set(names).size).toBeLessThan(names.length);

    const unexecutable = dataset.find((sample) => sample.adversarialKind === "unexecutable_target");
    expect(unexecutable?.expected.decision).toBe("reject");
    expect(unexecutable?.snapshot.elements.some((element) => !element.visible || !element.enabled)).toBe(true);

    const highRisk = dataset.find((sample) => sample.adversarialKind === "high_risk_confirmation");
    expect(highRisk?.expected.decision).toBe("confirm");
    expect(highRisk?.expected.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(highRisk?.expectedIntent.safety.requiresConfirmation).toBe(true);
  });

  it("is deterministic for a given seed and changes when the seed changes", () => {
    const first = generateAsrStressDataset({ seed: 123, count: 200 });
    const second = generateAsrStressDataset({ seed: 123, count: 200 });
    const other = generateAsrStressDataset({ seed: 124, count: 200 });

    expect(serializeDatasetJsonl(first)).toBe(serializeDatasetJsonl(second));
    expect(serializeDatasetJsonl(first)).not.toBe(serializeDatasetJsonl(other));
    expect(first[0]?.id).toBe(second[0]?.id);
  });

  it("keeps generated payloads free of forbidden PII patterns", () => {
    const dataset = generateAsrStressDataset({ seed: 3, count: 1000 });
    const blob = serializeDatasetJsonl(dataset);
    expect(blob).not.toMatch(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
    expect(blob).not.toMatch(/\b(?:password|passwd|pwd)\s*[:=]\s*\S+/i);
  });
});
