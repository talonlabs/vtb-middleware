import type { InteractiveElement, TargetDescriptor } from "@talonlabs/protocol";
import { cleanTargetHint } from "./asr-normalize.js";
import { containsCjk, containsLatinLetter } from "./language.js";
import { areCrossLingualSynonyms, containedLexiconEntry, expandSynonyms, extractConcepts, lookupLexicon } from "./lexicon.js";
import { canonicalNavName, isHeadSubtitleMatch, navNamesEquivalent } from "./nav-label.js";
import { normalizeText, tokenize } from "./normalize.js";
import { softTokenAlignment } from "./similarity.js";

const ROW_INDEX_KEYS = [
  "data-row-index",
  "aria-rowindex",
  "data-row",
  "row-index",
  "rowindex",
] as const;

const ROW_LABEL_KEYS = [
  "data-row-label",
  "aria-rowlabel",
  "data-row-name",
  "aria-describedby",
] as const;

const COLUMN_KEYS = [
  "data-column",
  "data-col-header",
  "data-column-header",
  "aria-colindex",
] as const;

const FRAME_KEYS = ["data-frame", "data-frame-id", "frame", "data-iframe"] as const;
const SHADOW_KEYS = ["data-shadow-root", "data-shadow", "shadow-root"] as const;
const SCOPE_KEYS = ["data-scope", "data-boundary"] as const;

export interface StructuralContext {
  rowIndex: number | null;
  rowLabel: string;
  columnLabel: string;
  frame: string;
  shadow: string;
  scope: string;
  ancestorText: string;
}

function firstAttribute(element: InteractiveElement, keys: readonly string[]): string {
  for (const key of keys) {
    const value = element.attributes[key];
    if (value && value.trim().length > 0) {
      return value.trim();
    }
  }
  return "";
}

function parsePositiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return parsed > 0 ? parsed : null;
}

export function readStructuralContext(element: InteractiveElement): StructuralContext {
  const rowIndexRaw = firstAttribute(element, ROW_INDEX_KEYS);
  const scope = firstAttribute(element, SCOPE_KEYS);
  const frameFromScope = scope.match(/frame:([^|]+)/i)?.[1]?.trim() ?? "";
  const shadowFromScope = scope.match(/shadow:([^|]+)/i)?.[1]?.trim() ?? "";
  return {
    rowIndex: parsePositiveInt(rowIndexRaw),
    rowLabel: firstAttribute(element, ROW_LABEL_KEYS),
    columnLabel: firstAttribute(element, COLUMN_KEYS),
    frame: firstAttribute(element, FRAME_KEYS) || frameFromScope,
    shadow: firstAttribute(element, SHADOW_KEYS) || shadowFromScope,
    scope,
    ancestorText: [
      firstAttribute(element, ROW_LABEL_KEYS),
      firstAttribute(element, COLUMN_KEYS),
      element.attributes["aria-description"] ?? "",
      element.attributes["data-ancestor"] ?? "",
    ]
      .filter((value) => value.trim().length > 0)
      .join(" "),
  };
}

export function contextFields(element: InteractiveElement): string[] {
  const context = readStructuralContext(element);
  return [context.rowLabel, context.columnLabel, context.ancestorText, context.frame, context.shadow, context.scope].filter(
    (value) => value.trim().length > 0,
  );
}

function hintCorpus(target: TargetDescriptor): string {
  return [target.raw, target.normalized, target.nameHint ?? ""].join(" ");
}

export function extractScopeHints(target: TargetDescriptor): { frames: string[]; shadows: string[] } {
  const corpus = hintCorpus(target);
  const lowered = corpus.toLowerCase();
  const frames: string[] = [];
  const shadows: string[] = [];

  for (const match of corpus.matchAll(/(?<![-A-Za-z0-9_])(?:iframe|frame)\b\s*[:=]?\s*([A-Za-z0-9._-]+)/gi)) {
    if (match[1] && !/^(the|a|an|in|on|shadow|iframe|frame)$/i.test(match[1])) {
      frames.push(match[1].toLowerCase());
    }
  }
  for (const match of corpus.matchAll(/(?<![-A-Za-z0-9_])shadow(?:\s+dom)?\b\s*[:=]?\s*([A-Za-z0-9._-]+)/gi)) {
    if (match[1] && !/^(the|a|an|in|on|dom|iframe|frame)$/i.test(match[1])) {
      shadows.push(match[1].toLowerCase());
    }
  }

  if (/\biframe\b|\bframe\b|\u6846\u67b6/.test(lowered) && frames.length === 0) {
    frames.push("*");
  }
  if (/\bshadow\b|\u5f71\u5b50|\u5f71\u5b50dom/.test(lowered) && shadows.length === 0) {
    shadows.push("*");
  }

  return { frames, shadows };
}

const LABEL_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "to",
  "by",
  "of",
  "for",
  "now",
  "please",
  "button",
  "field",
]);

function labelBag(value: string): Set<string> {
  const bag = new Set<string>();
  const entry = lookupLexicon(value);
  if (entry) {
    bag.add(entry.id);
  }
  for (const synonym of expandSynonyms(value)) {
    bag.add(synonym.toLowerCase());
  }
  for (const token of tokenize(value)) {
    const lowered = token.toLowerCase();
    if (LABEL_STOPWORDS.has(lowered)) {
      continue;
    }
    bag.add(lowered);
    const tokenEntry = lookupLexicon(token);
    if (tokenEntry) {
      bag.add(tokenEntry.id);
    }
  }
  for (const concept of extractConcepts(value)) {
    bag.add(concept.toLowerCase());
  }
  return bag;
}

export function extraLabelTokens(query: string, candidate: string): string[] {
  const queryEntry = lookupLexicon(query);
  const candidateEntry = lookupLexicon(candidate, { cleanHint: false }) ?? containedLexiconEntry(candidate);
  if (queryEntry && candidateEntry && queryEntry.id === candidateEntry.id) {
    return [];
  }
  if (
    normalizeText(query) === normalizeText(candidate) ||
    canonicalNavName(query) === canonicalNavName(candidate) ||
    navNamesEquivalent(query, candidate) ||
    isHeadSubtitleMatch(query, candidate) ||
    areCrossLingualSynonyms(query, candidate)
  ) {
    return [];
  }

  const queryBag = labelBag(query);
  const extras: string[] = [];
  for (const token of tokenize(candidate)) {
    const lowered = token.toLowerCase();
    if (LABEL_STOPWORDS.has(lowered) || queryBag.has(lowered)) {
      continue;
    }
    const tokenEntry = lookupLexicon(token);
    if (tokenEntry && queryBag.has(tokenEntry.id)) {
      continue;
    }
    extras.push(token);
  }
  return extras;
}

export function applySpecificityPenalty(query: string, candidate: string, score: number): number {
  if (score < 0.8) {
    return score;
  }
  const extras = extraLabelTokens(query, candidate);
  if (extras.length === 0) {
    return score;
  }
  const normalizedQuery = normalizeText(query);
  const normalizedCandidate = normalizeText(candidate);
  if (
    normalizedQuery.length === 0 ||
    normalizedCandidate === normalizedQuery ||
    canonicalNavName(query) === canonicalNavName(candidate) ||
    isHeadSubtitleMatch(query, candidate)
  ) {
    return score;
  }
  // ASR near-homophones (card/cart, in-bite/invite) should not look like extra
  // candidate tokens after soft alignment already accepted the label.
  if (softTokenAlignment(normalizedQuery, normalizedCandidate) >= 0.9) {
    return score;
  }
  return Math.max(0, score - Math.min(0.28, 0.12 * extras.length));
}

export function rowContextScore(
  target: TargetDescriptor,
  element: InteractiveElement,
  elements: readonly InteractiveElement[],
): { score: number; reason?: string } {
  const context = readStructuralContext(element);
  const corpus = hintCorpus(target);

  if (target.ordinal !== undefined && context.rowIndex !== null) {
    if (context.rowIndex === target.ordinal) {
      return { score: 1, reason: `row index ${target.ordinal} matches` };
    }
    return { score: 0.15, reason: `row index ${target.ordinal} does not match` };
  }

  if (context.rowLabel.length > 0) {
    const label = normalizeText(context.rowLabel);
    const query = normalizeText(corpus);
    if (label.length > 0 && (query.includes(label) || label.includes(query))) {
      return { score: 1, reason: "row label matches" };
    }
  }

  if (target.ordinal !== undefined) {
    const named = elements.filter((candidate) => candidate.accessibleName === element.accessibleName);
    const index = named.findIndex((candidate) => candidate.elementId === element.elementId) + 1;
    if (index === target.ordinal) {
      return { score: 1, reason: `ordinal ${target.ordinal} matches` };
    }
    return { score: 0.15, reason: `ordinal ${target.ordinal} does not match` };
  }

  return { score: 0.5 };
}

export function scopeContextScore(
  target: TargetDescriptor,
  element: InteractiveElement,
): { factor: number; reason?: string } {
  const hints = extractScopeHints(target);
  const context = readStructuralContext(element);
  const hasHint = hints.frames.length > 0 || hints.shadows.length > 0;
  if (!hasHint) {
    return { factor: 1 };
  }

  const frame = context.frame.toLowerCase();
  const shadow = context.shadow.toLowerCase();
  const scope = context.scope.toLowerCase();
  const frameHints = hints.frames;
  const shadowHints = hints.shadows;

  let matched = true;
  if (frameHints.length > 0) {
    matched = frameHints.some((hint) =>
      hint === "*" ? frame.length > 0 && frame !== "top" : frame.includes(hint) || scope.includes(hint),
    );
  }
  if (matched && shadowHints.length > 0) {
    matched = shadowHints.some((hint) =>
      hint === "*" ? shadow.length > 0 : shadow.includes(hint) || scope.includes(hint),
    );
  }

  if (matched) {
    return { factor: 1.04, reason: "frame or shadow scope matches" };
  }
  return { factor: 0.72, reason: "cross-frame decoy penalized" };
}

export function queryScript(target: TargetDescriptor): "en" | "zh" | "mixed" | "unknown" {
  const original = (target.nameHint ?? target.normalized ?? target.raw).trim();
  const hint = cleanTargetHint(original) || original;
  const cjk = containsCjk(hint);
  const latin = containsLatinLetter(hint);
  if (cjk && latin) {
    return "mixed";
  }
  if (cjk) {
    return "zh";
  }
  if (latin) {
    return "en";
  }
  return "unknown";
}

export function elementScript(element: InteractiveElement): "en" | "zh" | "mixed" | "unknown" {
  const name = element.accessibleName || element.text;
  const cjk = containsCjk(name);
  const latin = containsLatinLetter(name);
  if (cjk && latin) {
    return "mixed";
  }
  if (cjk) {
    return "zh";
  }
  if (latin) {
    return "en";
  }
  return "unknown";
}
