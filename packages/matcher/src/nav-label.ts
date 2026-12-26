import { compactCjk, normalizeText } from "./normalize.js";

const PAREN_BADGE = /\s*[\(\uff08]\s*\d+(?:[.,]\d+)?\s*[kmb]?\s*[\)\uff09]\s*$/i;
const KM_BADGE = /(?:\s+|(?<=\p{L}))\d+(?:[.,]\d+)?\s*[kmb]\s*$/iu;
const TRAILING_NUMBER = /^(.*\p{L}.*?)(?:\s+|(?<=\p{L}))\d+(?:[.,]\d+)?\s*$/u;
// Colon, fullwidth colon, slash, fullwidth slash, pipe, and middle-dot
// separators used by bilingual topic cards and subtitle navigation labels.
const SUBTITLE_SPLIT = /[:\uff1a\/\uff0f|\u00b7\u30fb]/;

function substantialHead(head: string): boolean {
  const trimmed = head.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (/\s/.test(trimmed)) {
    return true;
  }
  if ([...trimmed].some((character) => (character.codePointAt(0) ?? 0) >= 0x3400)) {
    return trimmed.length >= 2;
  }
  return trimmed.replace(/[^\p{L}\p{N}]+/gu, "").length >= 5;
}

/**
 * Remove trailing navigation counter badges such as ` 25`, ` 1.2k`, ` (2)`,
 * and glued `Issues25 (25)`. Ordinal labels like `Item 2` stay intact.
 */
export function stripTrailingCounterBadge(label: string): string {
  const original = label.trim();
  if (original.length === 0) {
    return original;
  }

  let current = original;
  let strippedParen = false;
  while (PAREN_BADGE.test(current)) {
    const next = current.replace(PAREN_BADGE, "").trim();
    if (next.length === 0 || next === current) {
      break;
    }
    current = next;
    strippedParen = true;
  }

  while (KM_BADGE.test(current)) {
    const next = current.replace(KM_BADGE, "").trim();
    if (next.length === 0 || next === current) {
      break;
    }
    current = next;
  }

  const numbered = current.match(TRAILING_NUMBER);
  if (numbered?.[1]) {
    const head = numbered[1].trim();
    if (strippedParen || substantialHead(head)) {
      current = head;
    }
  }

  return current.length > 0 ? current : original;
}

export function subtitleHead(label: string): string {
  const stripped = stripTrailingCounterBadge(label).normalize("NFKC").trim();
  const parts = stripped.split(SUBTITLE_SPLIT);
  if (parts.length < 2) {
    return stripped;
  }
  const head = (parts[0] ?? "").trim();
  const rest = parts.slice(1).join(" ").trim();
  if (head.length === 0 || rest.length === 0) {
    return stripped;
  }
  return head;
}

export function canonicalNavName(label: string): string {
  return normalizeText(stripTrailingCounterBadge(label));
}

export function navNamesEquivalent(left: string, right: string): boolean {
  const leftCanon = canonicalNavName(left);
  const rightCanon = canonicalNavName(right);
  if (leftCanon.length === 0 || rightCanon.length === 0) {
    return false;
  }
  if (leftCanon === rightCanon) {
    return true;
  }
  const leftHead = normalizeText(subtitleHead(left));
  const rightHead = normalizeText(subtitleHead(right));
  if (leftHead.length > 0 && leftHead === rightCanon) {
    return true;
  }
  if (rightHead.length > 0 && rightHead === leftCanon) {
    return true;
  }
  if (leftHead.length > 0 && leftHead === rightHead && (leftHead === leftCanon || rightHead === rightCanon)) {
    return true;
  }
  const leftCompact = compactCjk(stripTrailingCounterBadge(left));
  const rightCompact = compactCjk(stripTrailingCounterBadge(right));
  return leftCompact.length > 0 && leftCompact === rightCompact;
}

export function isHeadSubtitleMatch(query: string, candidate: string): boolean {
  const normalizedQuery = normalizeText(stripTrailingCounterBadge(query));
  if (normalizedQuery.length === 0) {
    return false;
  }
  const candidateHead = normalizeText(subtitleHead(candidate));
  const queryHead = normalizeText(subtitleHead(query));
  if (candidateHead.length > 0 && candidateHead === normalizedQuery && canonicalNavName(candidate) !== normalizedQuery) {
    return true;
  }
  if (queryHead.length > 0 && queryHead === canonicalNavName(candidate) && canonicalNavName(query) !== queryHead) {
    return true;
  }
  return false;
}
