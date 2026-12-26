export { extractSnapshot, normalizeSnapshot } from "./extract.js";
export { annotateDuplicateNames } from "./duplicate-names.js";
export { computeAccessibleName } from "./accessible-name.js";
export { stableFingerprint, fnv1aHex } from "./hash.js";
export { detectLocale } from "./language.js";
export type {
  ExtractionOptions,
  PageLanguage,
  RawAxNode,
  RawBoundingBox,
  RawCaptureInput,
  RawDomNode,
} from "./types.js";
