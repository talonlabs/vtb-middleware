import {
  ASR_ADVERSARIAL_KINDS,
  ASR_NOISE_CATEGORIES,
  type AsrStressDatasetSummary,
  type AsrStressSample,
} from "./asr-types.js";
import { LANGUAGE_MODES } from "./types.js";

export function summarizeAsrStressDataset(
  samples: readonly AsrStressSample[],
): AsrStressDatasetSummary {
  const byNoiseCategory = Object.fromEntries(
    ASR_NOISE_CATEGORIES.map((key) => [key, 0]),
  ) as AsrStressDatasetSummary["byNoiseCategory"];
  const byLanguage = Object.fromEntries(
    LANGUAGE_MODES.map((key) => [key, 0]),
  ) as AsrStressDatasetSummary["byLanguage"];
  const byAdversarialKind = Object.fromEntries(
    ASR_ADVERSARIAL_KINDS.map((key) => [key, 0]),
  ) as AsrStressDatasetSummary["byAdversarialKind"];

  let negativeCount = 0;
  let crossLingualCount = 0;

  for (const sample of samples) {
    byNoiseCategory[sample.noiseCategory] += 1;
    byLanguage[sample.languageMode] += 1;
    if (sample.crossLingual) {
      crossLingualCount += 1;
    }
    if (sample.polarity === "negative") {
      negativeCount += 1;
    }
    if (sample.adversarialKind) {
      byAdversarialKind[sample.adversarialKind] += 1;
    }
  }

  return {
    sampleCount: samples.length,
    negativeCount,
    negativeRatio: samples.length === 0 ? 0 : negativeCount / samples.length,
    crossLingualCount,
    byNoiseCategory,
    byLanguage,
    byAdversarialKind,
  };
}
