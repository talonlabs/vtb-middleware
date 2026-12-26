export { matchIntent, type MatchOptions } from "./match.js";
export { normalizeHref } from "./navigation.js";
export {
  calibrateDecisionConfidence,
  calibrateScore,
  DEFAULT_CALIBRATION,
  type CalibrationMethod,
  type CalibrationParams,
  type DecisionCalibrationInput,
} from "./calibrate.js";
export { DEFAULT_THRESHOLDS, type MatchThresholds } from "./policy.js";
export { ACTION_LEXICON, expandSynonyms, lookupLexicon } from "./lexicon.js";
export { cleanTargetHint } from "./asr-normalize.js";
export { normalizeText } from "./normalize.js";
export { detectLocale } from "./language.js";
export { boundedEditDistance, softTokenAlignment, compareText } from "./similarity.js";
