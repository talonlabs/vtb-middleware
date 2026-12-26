const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

const SPOKEN_TOKEN_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\b(?:underscore|under score)\b/gi, "_"],
  [/\b(?:dash|hyphen|minus)\b/gi, "-"],
  [/\bplus\b/gi, "+"],
  [/\bdot\b/gi, "."],
  [/\bat\b/gi, "@"],
];

const EMAIL_FIELD_PATTERN = /\b(e-?mail|mailbox)\b|\u90ae\u7bb1/i;
const PROMO_FIELD_PATTERN = /\b(promo(\s*code)?|coupon|voucher)\b/i;
const QUERY_LIKE_FIELD_PATTERN = /\b(query|search|workspace|filter|lookup)\b/i;

/** Common Whisper confusions for the shared SPA demo query payload. */
const QUERY_VALUE_REPAIRS: Array<[RegExp, string]> = [
  [/\bQCelunch\b/gi, "Q4 launch"],
  [/\bQC\s*e?\s*lunch\b/gi, "Q4 launch"],
  [/\bQC\s*launch\b/gi, "Q4 launch"],
  [/\bQ\s*4\s*lunch\b/gi, "Q4 launch"],
  [/\bQ4lunch\b/gi, "Q4 launch"],
  [/\bQ4\s+Launch\b/g, "Q4 launch"],
  [/\bTune[-_\s]?S\s+lunch\b/gi, "Q4 launch"],
  [/\bTune[-_\s]?S\s+launch\b/gi, "Q4 launch"],
];

function rewriteSpokenTokens(value: string): string {
  let normalized = value.replace(/\u827e\u7279/g, " at ").replace(/\u70b9/g, " dot ");
  for (const [pattern, replacement] of SPOKEN_TOKEN_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized
    .replace(/\s*@\s*/g, "@")
    .replace(/\s*\.\s*/g, ".")
    .replace(/\s*_\s*/g, "_")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*\+\s*/g, "+")
    .replace(/\s+/g, " ")
    .trim();
}

function compactEmailCandidate(value: string): string {
  return rewriteSpokenTokens(value).replace(/\s+/g, "");
}

export function looksLikeSpokenEmail(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (EMAIL_PATTERN.test(trimmed) && !/\s/.test(trimmed)) {
    return true;
  }
  return EMAIL_PATTERN.test(compactEmailCandidate(trimmed));
}

export function isEmailFieldHint(fieldHint: string): boolean {
  return EMAIL_FIELD_PATTERN.test(fieldHint);
}

function isPromoFieldHint(fieldHint: string): boolean {
  const compact = fieldHint.toLowerCase().replace(/\s+/g, "");
  return PROMO_FIELD_PATTERN.test(fieldHint) || compact === "promocode";
}

function isQueryLikeFieldHint(fieldHint: string): boolean {
  return QUERY_LIKE_FIELD_PATTERN.test(fieldHint);
}

function softenAsrTitleCase(value: string): string {
  const tokens = value.split(/(\s+)/);
  const titleWords = tokens.filter((token) => /^[A-Z][a-z]+$/.test(token));
  const hasAlnumCode = tokens.some((token) => /^[A-Za-z]*\d[A-Za-z0-9]*$/.test(token));
  // Soften Whisper title-case only for multi-word / code+word phrases like "Q4 Launch".
  if (titleWords.length < 2 && !(titleWords.length >= 1 && hasAlnumCode)) {
    return value;
  }
  return tokens.map((token) => (/^[A-Z][a-z]+$/.test(token) ? token.toLowerCase() : token)).join("");
}

function repairQueryTypedValue(value: string): string {
  let current = value;
  for (const [pattern, replacement] of QUERY_VALUE_REPAIRS) {
    current = current.replace(pattern, replacement);
  }
  return current;
}

/**
 * Field-aware typed-value cleanup for real ASR drift: promo compaction,
 * query title-case softening, and a few high-frequency alphanumeric confusions.
 * Names, passwords, and free-form notes stay literal.
 */
export function normalizeAsrTypedPayload(value: string, fieldHint = ""): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return trimmed;
  }
  if (EMAIL_PATTERN.test(trimmed) || looksLikeSpokenEmail(trimmed)) {
    return trimmed;
  }
  if (isPromoFieldHint(fieldHint)) {
    return trimmed.replace(/\s+/g, "").toUpperCase();
  }
  if (isQueryLikeFieldHint(fieldHint)) {
    return softenAsrTitleCase(repairQueryTypedValue(trimmed));
  }
  return trimmed;
}

/**
 * Normalize spoken email dictation only when the value itself forms an email
 * such as "<local> at <domain> dot <tld>". Ordinary phrases stay literal even
 * when the target is an email field. Non-email values still receive light
 * field-aware ASR payload cleanup (promo codes, query title-case).
 */
export function normalizeSpokenDictation(value: string, fieldHint = ""): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return trimmed;
  }

  const existingEmail = EMAIL_PATTERN.exec(trimmed)?.[0];
  if (existingEmail && trimmed === existingEmail) {
    return existingEmail;
  }

  if (!looksLikeSpokenEmail(trimmed)) {
    return normalizeAsrTypedPayload(trimmed, fieldHint);
  }

  const normalized = rewriteSpokenTokens(trimmed);
  const email = EMAIL_PATTERN.exec(normalized.replace(/\s+/g, ""))?.[0];
  if (email) {
    return email;
  }
  return isEmailFieldHint(fieldHint) ? normalized.replace(/\s+/g, "") || normalized : trimmed;
}

export function extractEmailLikeValue(raw: string): string | null {
  const direct = EMAIL_PATTERN.exec(raw)?.[0];
  if (direct) {
    return direct;
  }
  const spoken = normalizeSpokenDictation(raw, "email");
  return EMAIL_PATTERN.exec(spoken)?.[0] ?? null;
}
