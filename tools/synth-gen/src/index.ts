export { DEFAULT_SAMPLE_COUNT, generateColdStartDataset } from "./generator.js";
export {
  DEFAULT_COMPLEX_DOM_SAMPLE_COUNT,
  generateComplexDomDataset,
} from "./complex-generator.js";
export {
  DEFAULT_ASR_STRESS_SAMPLE_COUNT,
  generateAsrStressDataset,
} from "./asr-generator.js";
export { parseCliArgs, runSynthGenCli } from "./cli.js";
export { serializeDatasetJsonl, summarizeDataset } from "./summary.js";
export { summarizeComplexDomDataset } from "./complex-summary.js";
export { summarizeAsrStressDataset } from "./asr-summary.js";
export {
  ADVERSARIAL_KINDS,
  LANGUAGE_MODES,
  TASK_CATEGORIES,
  type AdversarialKind,
  type DatasetSummary,
  type ExpectedOutcome,
  type GenerateOptions,
  type LanguageMode,
  type SynthSample,
  type TaskCategory,
} from "./types.js";
export {
  COMPLEX_ADVERSARIAL_KINDS,
  COMPLEX_DOM_SCENARIOS,
  type ComplexAdversarialKind,
  type ComplexDomDatasetSummary,
  type ComplexDomGenerateOptions,
  type ComplexDomSample,
  type ComplexDomScenario,
} from "./complex-types.js";
export {
  ASR_ADVERSARIAL_KINDS,
  ASR_NOISE_CATEGORIES,
  ASR_POSITIVE_NOISE_CATEGORIES,
  type AsrAdversarialKind,
  type AsrNoiseCategory,
  type AsrPositiveNoiseCategory,
  type AsrStressDatasetSummary,
  type AsrStressGenerateOptions,
  type AsrStressSample,
} from "./asr-types.js";

export const PACKAGE_STATUS = "ready" as const;
export const PACKAGE_NAME = "@talonlabs/synth-gen" as const;
