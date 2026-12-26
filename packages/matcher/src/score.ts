import type {
  ActionVerb,
  CrossLingualMatchMetadata,
  InteractiveElement,
  Locale,
  TargetDescriptor,
} from "@talonlabs/protocol";
import {
  applySpecificityPenalty,
  contextFields,
  readStructuralContext,
  rowContextScore,
  scopeContextScore,
} from "./context.js";
import { cleanTargetHint } from "./asr-normalize.js";
import { detectLocale } from "./language.js";
import { lookupLexicon } from "./lexicon.js";
import { canonicalNavName } from "./nav-label.js";
import { bestTextMatch, compareText } from "./similarity.js";
import { isEditableRole, roleCompatibility } from "./roles.js";

export interface ScoredElement {
  element: InteractiveElement;
  rawScore: number;
  reasons: string[];
  crossLingual: CrossLingualMatchMetadata;
}

function originalQueryTexts(target: TargetDescriptor): string[] {
  return [...new Set(
    [target.normalized, target.raw, target.nameHint ?? ""]
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  )];
}

function queryTexts(target: TargetDescriptor): string[] {
  const originals = originalQueryTexts(target);
  const expanded: string[] = [];
  for (const value of originals) {
    const cleaned = cleanTargetHint(value);
    if (cleaned.length > 0) {
      expanded.push(cleaned);
    }
    expanded.push(value);
  }
  return [...new Set(expanded)];
}

function elementFields(element: InteractiveElement): string[] {
  return [
    element.accessibleName,
    element.text,
    element.attributes["aria-label"] ?? "",
    element.attributes.placeholder ?? "",
    element.attributes.title ?? "",
    element.attributes.alt ?? "",
    element.attributes.value ?? "",
    element.attributes.name ?? "",
    element.attributes.id ?? "",
    ...contextFields(element),
  ].filter((value) => value.trim().length > 0);
}

export function isSearchControl(element: InteractiveElement): boolean {
  const role = element.role.trim().toLowerCase();
  const type = (element.attributes.type ?? "").trim().toLowerCase();
  return role === "searchbox" || type === "search";
}

function isSearchQuery(target: TargetDescriptor): boolean {
  const texts = [target.normalized, target.raw, target.nameHint ?? ""];
  return texts.some((value) => lookupLexicon(value)?.id === "search" || canonicalNavName(value) === "search");
}

function isEditableElement(element: InteractiveElement): boolean {
  return isEditableRole(element.role) || isSearchControl(element);
}

function spatialScore(
  target: TargetDescriptor,
  element: InteractiveElement,
  elements: readonly InteractiveElement[],
): { score: number; reason?: string } {
  if (target.ordinal !== undefined) {
    return rowContextScore(target, element, elements);
  }

  const row = rowContextScore(target, element, elements);
  if (row.reason) {
    return row;
  }

  if (!target.spatialHint) {
    return { score: 0.5 };
  }

  const ranked = [...elements].sort((left, right) => {
    if (target.spatialHint === "left" || target.spatialHint === "right") {
      return left.boundingBox.x - right.boundingBox.x;
    }
    return left.boundingBox.y - right.boundingBox.y;
  });

  const first = ranked[0];
  const last = ranked[ranked.length - 1];
  if (target.spatialHint === "first" || target.spatialHint === "above" || target.spatialHint === "left") {
    if (first?.elementId === element.elementId) {
      return { score: 1, reason: `spatial hint ${target.spatialHint}` };
    }
    return { score: 0.2 };
  }
  if (target.spatialHint === "last" || target.spatialHint === "below" || target.spatialHint === "right") {
    if (last?.elementId === element.elementId) {
      return { score: 1, reason: `spatial hint ${target.spatialHint}` };
    }
    return { score: 0.2 };
  }
  return { score: 0.5 };
}

export function scoreElement(
  action: ActionVerb,
  target: TargetDescriptor,
  element: InteractiveElement,
  elements: readonly InteractiveElement[],
): ScoredElement {
  const originals = originalQueryTexts(target);
  const queries = queryTexts(target);
  const fields = elementFields(element);
  let nameMatch = compareText(originals[0] ?? "", element.accessibleName);
  for (const query of originals) {
    const candidate = bestTextMatch(query, [element.accessibleName, element.text]);
    if (candidate.score > nameMatch.score) {
      nameMatch = candidate;
    }
  }
  // Verb-stripped hints help leftover ASR verbs, but they must not override an
  // already strong match against the spoken label, such as "Open Danger".
  if (nameMatch.score < 0.94) {
    for (const query of queries) {
      const candidate = bestTextMatch(query, [element.accessibleName, element.text]);
      if (candidate.score > nameMatch.score) {
        nameMatch = candidate;
      }
    }
  }
  const rowLabel = readStructuralContext(element).rowLabel;
  if (rowLabel.length > 0 && nameMatch.score < 0.94) {
    for (const query of [...originals, ...queries]) {
      const rowMatch = bestTextMatch(query, [rowLabel]);
      if (rowMatch.score >= 0.94) {
        nameMatch = {
          ...rowMatch,
          score: Math.max(rowMatch.score, 0.96),
          matchedText: rowLabel,
        };
        break;
      }
    }
  }
  const specificityQuery = queries[0] ?? target.raw;
  nameMatch = {
    ...nameMatch,
    score: applySpecificityPenalty(specificityQuery, element.accessibleName || element.text, nameMatch.score),
  };

  let fieldMatch = nameMatch;
  if (nameMatch.score < 0.94) {
    for (const query of queries) {
      const candidate = bestTextMatch(query, fields);
      if (candidate.score > fieldMatch.score) {
        fieldMatch = {
          ...candidate,
          score: applySpecificityPenalty(query, candidate.matchedText || element.accessibleName, candidate.score),
        };
      }
    }
  }

  let roleScore = roleCompatibility(action, element.role, target.roleHint);
  if (action === "type" && isSearchControl(element)) {
    roleScore = Math.max(roleScore, 0.98);
  }
  const spatial = spatialScore(target, element, elements);
  const scope = scopeContextScore(target, element);
  let rawScore = Math.min(
    1,
    (0.5 * nameMatch.score + 0.2 * fieldMatch.score + 0.15 * roleScore + 0.15 * spatial.score) *
      scope.factor,
  );
  if (action === "type" && !isEditableElement(element)) {
    rawScore *= 0.38;
  }
  if (action === "type" && isSearchQuery(target) && isSearchControl(element) && nameMatch.score >= 0.9) {
    rawScore = Math.min(1, rawScore + 0.04);
  }

  const reasons: string[] = [];
  if (nameMatch.score >= 0.9) {
    reasons.push(`accessible name ${nameMatch.strategy} match`);
  } else if (fieldMatch.score >= 0.7) {
    reasons.push(`field ${fieldMatch.strategy} match`);
  }
  if (roleScore >= 0.85) {
    reasons.push("role compatible");
  }
  if (spatial.reason) {
    reasons.push(spatial.reason);
  }
  if (scope.reason) {
    reasons.push(scope.reason);
  }
  if (reasons.length === 0) {
    reasons.push("weak multi-feature overlap");
  }

  const queryText = target.raw;
  const queryLocale: Locale = target.locale;
  const elementLocale = element.languageHints?.accessibleNameLocale
    ?? detectLocale(element.accessibleName || element.text);
  const strategy =
    nameMatch.strategy === "none" && fieldMatch.strategy !== "none"
      ? fieldMatch.strategy
      : nameMatch.strategy;

  return {
    element,
    rawScore,
    reasons,
    crossLingual: {
      queryLocale,
      elementLocale,
      strategy: target.crossLingual && strategy === "exact" ? "translation" : strategy,
      queryText,
      matchedText: nameMatch.matchedText || fieldMatch.matchedText || element.accessibleName,
    },
  };
}
