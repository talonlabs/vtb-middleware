import {
  COMPLEX_ADVERSARIAL_KINDS,
  COMPLEX_DOM_SCENARIOS,
  type ComplexDomDatasetSummary,
  type ComplexDomSample,
} from "./complex-types.js";
import { LANGUAGE_MODES } from "./types.js";

export function summarizeComplexDomDataset(
  samples: readonly ComplexDomSample[],
): ComplexDomDatasetSummary {
  const byScenario = Object.fromEntries(
    COMPLEX_DOM_SCENARIOS.map((key) => [key, 0]),
  ) as ComplexDomDatasetSummary["byScenario"];
  const byLanguage = Object.fromEntries(
    LANGUAGE_MODES.map((key) => [key, 0]),
  ) as ComplexDomDatasetSummary["byLanguage"];
  const byAdversarialKind = Object.fromEntries(
    COMPLEX_ADVERSARIAL_KINDS.map((key) => [key, 0]),
  ) as ComplexDomDatasetSummary["byAdversarialKind"];

  let negativeCount = 0;
  let crossLingualCount = 0;

  for (const sample of samples) {
    byScenario[sample.scenario] += 1;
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
    byScenario,
    byLanguage,
    byAdversarialKind,
  };
}
