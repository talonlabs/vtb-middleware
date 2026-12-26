import {
  ADVERSARIAL_KINDS,
  LANGUAGE_MODES,
  TASK_CATEGORIES,
  type DatasetSummary,
  type SynthSample,
} from "./types.js";

export function summarizeDataset(samples: readonly SynthSample[]): DatasetSummary {
  const byCategory = Object.fromEntries(TASK_CATEGORIES.map((key) => [key, 0])) as DatasetSummary["byCategory"];
  const byLanguage = Object.fromEntries(LANGUAGE_MODES.map((key) => [key, 0])) as DatasetSummary["byLanguage"];
  const byAdversarialKind = Object.fromEntries(
    ADVERSARIAL_KINDS.map((key) => [key, 0]),
  ) as DatasetSummary["byAdversarialKind"];

  let negativeCount = 0;
  let crossLingualCount = 0;

  for (const sample of samples) {
    byCategory[sample.category] += 1;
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
    byCategory,
    byLanguage,
    byAdversarialKind,
  };
}

export function serializeDatasetJsonl(samples: readonly object[]): string {
  return `${samples.map((sample) => JSON.stringify(sample)).join("\n")}\n`;
}
