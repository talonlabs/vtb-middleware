import {
  SCHEMA_VERSION,
  parseConfidenceEnvelope,
  type ConfidenceEnvelope,
  type DOMSnapshot,
  type IntentIR,
  type InteractiveElement,
  type MatchCandidate,
} from "@talonlabs/protocol";
import {
  calibrateDecisionConfidence,
  calibrateScore,
  DEFAULT_CALIBRATION,
  type CalibrationParams,
} from "./calibrate.js";
import {
  decideEnvelope,
  DEFAULT_THRESHOLDS,
  type MatchThresholds,
} from "./policy.js";
import { preferredMixedScript } from "./asr-normalize.js";
import { elementScript, queryScript, readStructuralContext } from "./context.js";
import { containsCjk, containsLatinLetter } from "./language.js";
import {
  hrefsEquivalent,
  hrefsLocaleEquivalent,
  isInViewport,
  isMatchableControl,
  isNavigationControl,
  isPrimaryLandmark,
  landmarkPriority,
  localePreferenceScore,
  rowLabelOf,
} from "./navigation.js";
import { canonicalNavName, isHeadSubtitleMatch, navNamesEquivalent } from "./nav-label.js";
import { lookupLexicon } from "./lexicon.js";
import { normalizeText } from "./normalize.js";
import { isSearchControl, scoreElement } from "./score.js";
import { compareText } from "./similarity.js";

export interface MatchOptions {
  topK?: number;
  thresholds?: MatchThresholds;
  calibration?: CalibrationParams;
  duplicateMargin?: number;
  context?: string;
}

const DEFAULT_TOP_K = 5;
const DEFAULT_DUPLICATE_MARGIN = 0.12;
const DEFAULT_TOP_MARGIN = 0.04;

function isHighRiskIntent(intent: IntentIR): boolean {
  return (
    intent.safety.requiresConfirmation ||
    intent.safety.riskLevel === "high" ||
    intent.safety.riskLevel === "critical"
  );
}

function withDecisionConfidence(
  envelope: ConfidenceEnvelope,
  intent: IntentIR,
  matchScore: number,
  margin: number,
): ConfidenceEnvelope {
  return parseConfidenceEnvelope({
    ...envelope,
    calibratedScore: calibrateDecisionConfidence({
      decision: envelope.decision,
      failClosedReason: envelope.failClosedReason,
      matchScore,
      margin,
      highRisk: isHighRiskIntent(intent),
    }),
  });
}

function toCandidate(
  scored: ReturnType<typeof scoreElement>,
  calibrated: number,
  rank: number,
): MatchCandidate {
  return {
    schemaVersion: SCHEMA_VERSION,
    elementId: scored.element.elementId,
    fingerprint: scored.element.fingerprint,
    score: calibrated,
    rank,
    reasons: scored.reasons,
    crossLingual: scored.crossLingual,
  };
}

function sameCanonicalName(left: string, right: string): boolean {
  return canonicalNavName(left) === canonicalNavName(right) || navNamesEquivalent(left, right);
}

function namesMatchForDuplicate(left: InteractiveElement, right: InteractiveElement): boolean {
  if (left.accessibleName === right.accessibleName) {
    return true;
  }
  if (isNavigationControl(left) || isNavigationControl(right)) {
    return sameCanonicalName(left.accessibleName, right.accessibleName);
  }
  return canonicalNavName(left.accessibleName) === canonicalNavName(right.accessibleName);
}

function duplicateAmbiguous(
  snapshot: DOMSnapshot,
  ranked: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
  intent: IntentIR,
  margin: number,
): boolean {
  const top = ranked[0];
  if (!top) {
    return false;
  }
  const canonicalRivals = ranked.filter(
    (candidate) =>
      candidate.element.elementId !== top.element.elementId &&
      namesMatchForDuplicate(top.element, candidate.element),
  );
  if (!top.element.duplicateName.ambiguous && canonicalRivals.length === 0) {
    return false;
  }
  if (
    intent.action === "type" &&
    queryIsSearch(intent) &&
    isSearchControl(top.element) &&
    canonicalRivals.every(
      (candidate) =>
        isSearchControl(candidate.element) || canonicalNavName(candidate.element.accessibleName) === "search",
    )
  ) {
    return false;
  }

  const target = intent.target;
  if (target?.ordinal !== undefined) {
    const group = snapshot.elements.filter(
      (element) =>
        element.visible &&
        element.enabled &&
        sameCanonicalName(element.accessibleName, top.element.accessibleName),
    );
    const ordinalMatches = group.filter((element, index) => {
      const rowIndex = readStructuralContext(element).rowIndex;
      return rowIndex === target.ordinal || index + 1 === target.ordinal;
    });
    if (
      ordinalMatches.length === 1 &&
      ordinalMatches[0]?.elementId === top.element.elementId
    ) {
      return false;
    }
  }

  if (target?.spatialHint) {
    const rival = ranked.find(
      (candidate) =>
        candidate.element.elementId !== top.element.elementId &&
        namesMatchForDuplicate(top.element, candidate.element),
    );
    if (!rival || top.calibrated - rival.calibrated >= margin) {
      return false;
    }
  }

  const scopeHinted = ranked.filter((candidate) =>
    candidate.reasons.includes("frame or shadow scope matches"),
  );
  if (
    scopeHinted.length === 1 &&
    scopeHinted[0]?.element.elementId === top.element.elementId
  ) {
    return false;
  }

  const sameNameRival = ranked.find(
    (candidate) =>
      candidate.element.elementId !== top.element.elementId &&
      namesMatchForDuplicate(top.element, candidate.element),
  );
  if (!sameNameRival) {
    return false;
  }
  if (
    top.element.attributes["data-vtb-layer"] === "foreground" &&
    sameNameRival.element.attributes["data-vtb-layer"] !== "foreground"
  ) {
    return false;
  }

  const query = queryLabel(intent);
  const rowLabel = normalizeText(rowLabelOf(top.element));
  if (rowLabel.length > 0 && query.length > 0 && (query.includes(rowLabel) || rowLabel.includes(query))) {
    const namedRows = snapshot.elements.filter((element) => {
      if (!isMatchableControl(element) || !sameCanonicalName(element.accessibleName, top.element.accessibleName)) {
        return false;
      }
      const label = normalizeText(rowLabelOf(element));
      return label.length > 0 && (query.includes(label) || label.includes(query));
    });
    if (namedRows.length === 1 && namedRows[0]?.elementId === top.element.elementId) {
      return false;
    }
  }

  if (isNavigationControl(top.element) && intent.action === "click") {
    const rivals = ranked.filter(
      (candidate) =>
        candidate.element.elementId !== top.element.elementId &&
        namesMatchForDuplicate(top.element, candidate.element),
    );
    if (
      rivals.length > 0 &&
      rivals.every(
        (candidate) =>
          isNavigationControl(candidate.element) &&
          (hrefsEquivalent(top.element, candidate.element, snapshot.url) ||
            hrefsLocaleEquivalent(top.element, candidate.element, snapshot.url)),
      )
    ) {
      return false;
    }
    if (
      isPrimaryLandmark(top.element) &&
      rivals.length > 0 &&
      rivals.every(
        (candidate) => isNavigationControl(candidate.element) && candidate.element.landmark === "footer",
      )
    ) {
      return false;
    }
    const sameNameNav = [top, ...rivals].filter((candidate) => isNavigationControl(candidate.element));
    const inViewport = sameNameNav.filter((candidate) => isInViewport(candidate.element, snapshot));
    if (inViewport.length === 1 && inViewport[0]?.element.elementId === top.element.elementId) {
      return false;
    }
    const disclosureRivals = rivals.filter((candidate) => !isNavigationControl(candidate.element));
    const navRivals = rivals.filter((candidate) => isNavigationControl(candidate.element));
    if (
      Boolean(top.element.href || top.element.attributes.href) &&
      disclosureRivals.length > 0 &&
      (navRivals.length === 0 ||
        navRivals.every(
          (candidate) =>
            hrefsEquivalent(top.element, candidate.element, snapshot.url) ||
            hrefsLocaleEquivalent(top.element, candidate.element, snapshot.url),
        ))
    ) {
      return false;
    }
  }

  return top.calibrated - sameNameRival.calibrated < margin;
}

function queryHasSubtitle(intent: IntentIR): boolean {
  const raw = (intent.target?.normalized || intent.target?.raw || intent.target?.nameHint || "").normalize("NFKC");
  return /[:\uff1a]/.test(raw);
}

function preferNavigationCandidate(
  snapshot: DOMSnapshot,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
  intent: IntentIR,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  const top = scored[0];
  if (!top || !isNavigationControl(top.element)) {
    return scored;
  }
  const cluster = scored.filter(
    (candidate) =>
      namesMatchForDuplicate(top.element, candidate.element) &&
      isNavigationControl(candidate.element),
  );
  if (cluster.length < 2) {
    return scored;
  }
  const identicalHref = cluster.every(
    (candidate) =>
      hrefsEquivalent(top.element, candidate.element, snapshot.url) ||
      hrefsLocaleEquivalent(top.element, candidate.element, snapshot.url),
  );
  const footerSplit =
    cluster.some((candidate) => isPrimaryLandmark(candidate.element)) &&
    cluster.some((candidate) => candidate.element.landmark === "footer");
  const viewportHits = cluster.filter((candidate) => isInViewport(candidate.element, snapshot));
  if (!identicalHref && !footerSplit && viewportHits.length !== 1) {
    return scored;
  }
  const queryCanon = queryLabel(intent);
  const rankedCluster = [...cluster].sort((left, right) => {
    if (queryHasSubtitle(intent)) {
      const leftExact = Number(canonicalNavName(left.element.accessibleName) === queryCanon);
      const rightExact = Number(canonicalNavName(right.element.accessibleName) === queryCanon);
      if (rightExact !== leftExact) {
        return rightExact - leftExact;
      }
    }
    const localeDelta = localePreferenceScore(right.element, snapshot) - localePreferenceScore(left.element, snapshot);
    if (localeDelta !== 0) {
      return localeDelta;
    }
    const viewportDelta =
      Number(isInViewport(right.element, snapshot)) - Number(isInViewport(left.element, snapshot));
    if (viewportDelta !== 0) {
      return viewportDelta;
    }
    const landmarkDelta = landmarkPriority(right.element) - landmarkPriority(left.element);
    if (landmarkDelta !== 0) {
      return landmarkDelta;
    }
    return right.calibrated - left.calibrated;
  });
  const winner = rankedCluster[0];
  if (!winner) {
    return scored;
  }
  return [winner, ...scored.filter((candidate) => candidate.element.elementId !== winner.element.elementId)];
}

function applyScriptPreference(
  intent: IntentIR,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
  calibration: CalibrationParams,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  const target = intent.target;
  if (!target) {
    return scored;
  }
  const originalHint = (target.raw || target.normalized || target.nameHint || "").trim();
  const originalMixed = containsCjk(originalHint) && containsLatinLetter(originalHint);
  let script = queryScript(target);
  if (originalMixed) {
    script = preferredMixedScript(originalHint) ?? script;
  }
  if (script !== "en" && script !== "zh") {
    return scored;
  }

  const sameScriptStrong = scored.some(
    (candidate) => elementScript(candidate.element) === script && candidate.rawScore >= 0.82,
  );
  if (!sameScriptStrong) {
    return scored;
  }

  const boost = originalMixed ? 0.04 : 0.025;
  // Keep translated siblings well below unrelated-runner-up prompt thresholds
  // when a strong same-script label is already present.
  const penalty = originalMixed ? 0.28 : 0.3;

  return scored.map((candidate) => {
    const candidateScript = elementScript(candidate.element);
    if (candidateScript === script) {
      const rawScore = Math.min(1, candidate.rawScore + boost);
      return {
        ...candidate,
        rawScore,
        calibrated: calibrateScore(rawScore, calibration),
        reasons: [...candidate.reasons, "same-script label preferred"],
      };
    }
    if (candidateScript === "en" || candidateScript === "zh") {
      const rawScore = candidate.rawScore * penalty;
      return {
        ...candidate,
        rawScore,
        calibrated: calibrateScore(rawScore, calibration),
        reasons: [...candidate.reasons, "translated sibling deprioritized"],
      };
    }
    return candidate;
  });
}

function normalizedLabel(value: string): string {
  return canonicalNavName(value);
}

function queryLabel(intent: IntentIR): string {
  return normalizedLabel(intent.target?.normalized || intent.target?.raw || intent.target?.nameHint || "");
}

function exactLabelMatch(intent: IntentIR, elementName: string): boolean {
  const query = queryLabel(intent);
  const candidate = normalizedLabel(elementName);
  return query.length > 0 && (candidate === query || navNamesEquivalent(query, elementName));
}

function prefixMatchQuality(
  intent: IntentIR,
  candidate: ReturnType<typeof scoreElement> & { calibrated: number },
): number {
  const query = queryLabel(intent);
  if (query.length === 0) {
    return 0;
  }
  const rawName = candidate.element.accessibleName;
  const name = normalizedLabel(rawName);
  if (name === query || navNamesEquivalent(query, rawName)) {
    return 4;
  }
  if (isHeadSubtitleMatch(query, rawName)) {
    return 3;
  }
  if (name.startsWith(`${query} `)) {
    // Prefer the shortest remaining suffix among plain prefix labels
    // ("HTML examples" over "HTML charset settings").
    const suffixLength = Math.max(0, name.length - query.length);
    return 2 + 1 / (1 + suffixLength);
  }
  return 0;
}

function isUniquePrefixCandidate(
  intent: IntentIR,
  candidate: ReturnType<typeof scoreElement> & { calibrated: number },
): boolean {
  return prefixMatchQuality(intent, candidate) > 0;
}

function uniquePrefixHits(
  intent: IntentIR,
  ranked: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  const hits = ranked.filter((candidate) => isUniquePrefixCandidate(intent, candidate));
  if (hits.length <= 1) {
    return hits;
  }
  let bestQuality = 0;
  for (const hit of hits) {
    bestQuality = Math.max(bestQuality, prefixMatchQuality(intent, hit));
  }
  const topTier = hits.filter((hit) => Math.abs(prefixMatchQuality(intent, hit) - bestQuality) < 1e-9);
  if (topTier.length <= 1) {
    return topTier;
  }
  // Exact / head-subtitle equivalents stay multi-hit so href and landmark
  // preference can still choose main over footer. Only plain prefix labels
  // ("HTML examples" vs "HTML charset settings") collapse to the shortest.
  if (bestQuality >= 3) {
    return topTier;
  }
  const sorted = [...topTier].sort(
    (left, right) =>
      normalizedLabel(left.element.accessibleName).length - normalizedLabel(right.element.accessibleName).length,
  );
  const shortest = sorted[0];
  const second = sorted[1];
  if (
    shortest &&
    second &&
    normalizedLabel(shortest.element.accessibleName).length <
      normalizedLabel(second.element.accessibleName).length
  ) {
    return [shortest];
  }
  return topTier;
}

function uniquePrefixMatch(
  intent: IntentIR,
  ranked: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
): boolean {
  const prefixHits = uniquePrefixHits(intent, ranked);
  return prefixHits.length === 1 && prefixHits[0]?.element.elementId === ranked[0]?.element.elementId;
}

function preferUniquePrefixCandidate(
  intent: IntentIR,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  if (intent.action !== "click" || isHighRiskIntent(intent) || scored.length === 0) {
    return scored;
  }
  const prefixHits = uniquePrefixHits(intent, scored);
  if (prefixHits.length !== 1 || !prefixHits[0]) {
    return scored;
  }
  const winner = prefixHits[0];
  if (winner.element.elementId === scored[0]?.element.elementId) {
    return scored;
  }
  return [winner, ...scored.filter((candidate) => candidate.element.elementId !== winner.element.elementId)];
}

function queryIsSearch(intent: IntentIR): boolean {
  const label = intent.target?.normalized || intent.target?.raw || intent.target?.nameHint || "";
  return lookupLexicon(label)?.id === "search" || canonicalNavName(label) === "search";
}

function contextConstraintOf(intent: IntentIR, options: MatchOptions): string | undefined {
  if (typeof options.context === "string" && options.context.trim().length > 0) {
    return options.context.trim();
  }
  const fromIntent = intent.parameters.context;
  if (typeof fromIntent === "string" && fromIntent.trim().length > 0) {
    return fromIntent.trim();
  }
  return undefined;
}

function structuralContextText(element: InteractiveElement): string {
  return [
    element.landmark ?? "",
    element.attributes["data-row-label"] ?? "",
    element.attributes["data-ancestor"] ?? "",
    element.attributes["data-context"] ?? "",
    element.attributes["aria-description"] ?? "",
    element.attributes["data-scope"] ?? "",
  ]
    .filter((value) => value.trim().length > 0)
    .join(" ");
}

function elementMatchesContext(element: InteractiveElement, constraint: string): boolean {
  const haystack = normalizeText(structuralContextText(element));
  const needle = normalizeText(constraint);
  return needle.length > 0 && haystack.includes(needle);
}

function applyContextConstraint(
  intent: IntentIR,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
  constraint: string,
): {
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>;
  unique: boolean;
  failed: boolean;
} {
  const query = queryLabel(intent);
  const nameMatches = scored.filter((candidate) => {
    if (query.length === 0) {
      return true;
    }
    return (
      namesMatchForDuplicate(candidate.element, {
        ...candidate.element,
        accessibleName: intent.target?.nameHint || intent.target?.raw || candidate.element.accessibleName,
      }) ||
      normalizedLabel(candidate.element.accessibleName) === query ||
      candidate.element.accessibleName.toLowerCase() === (intent.target?.raw ?? "").toLowerCase()
    );
  });
  const pool = nameMatches.length > 0 ? nameMatches : scored;
  const hits = pool.filter((candidate) => elementMatchesContext(candidate.element, constraint));
  if (hits.length === 1 && hits[0]) {
    const winner = hits[0];
    return {
      scored: [winner, ...scored.filter((candidate) => candidate.element.elementId !== winner.element.elementId)],
      unique: true,
      failed: false,
    };
  }
  return { scored, unique: false, failed: true };
}

function preferSearchField(
  intent: IntentIR,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  if (intent.action !== "type" || !queryIsSearch(intent) || scored.length === 0) {
    return scored;
  }
  const searchFields = scored.filter((candidate) => isSearchControl(candidate.element));
  if (searchFields.length === 0) {
    return scored;
  }
  const winner = searchFields[0];
  if (!winner || winner.element.elementId === scored[0]?.element.elementId) {
    return scored;
  }
  return [winner, ...scored.filter((candidate) => candidate.element.elementId !== winner.element.elementId)];
}

/**
 * Prefer a unique row checkbox/switch whose row label matches the spoken item
 * name (e.g. "click Buy milk") over an exact-name label or a destructive
 * sibling that only shares the row label via attributes.
 */
function preferRowCheckboxCandidate(
  intent: IntentIR,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  if (intent.action !== "click" || isHighRiskIntent(intent) || scored.length === 0) {
    return scored;
  }
  const query = (intent.target?.normalized || intent.target?.raw || intent.target?.nameHint || "").trim();
  if (query.length === 0) {
    return scored;
  }
  const hits = scored.filter((candidate) => {
    const role = candidate.element.role.trim().toLowerCase();
    if (role !== "checkbox" && role !== "switch") {
      return false;
    }
    const rowLabel = readStructuralContext(candidate.element).rowLabel;
    if (!rowLabel) {
      return false;
    }
    return (
      normalizeText(rowLabel) === normalizeText(query) || compareText(query, rowLabel).score >= 0.94
    );
  });
  if (hits.length !== 1 || !hits[0]) {
    return scored;
  }
  const winner = hits[0];
  if (winner.element.elementId === scored[0]?.element.elementId) {
    return scored;
  }
  return [winner, ...scored.filter((candidate) => candidate.element.elementId !== winner.element.elementId)];
}

function preferNavigationLinkOverDisclosure(
  intent: IntentIR,
  scored: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
): Array<ReturnType<typeof scoreElement> & { calibrated: number }> {
  const top = scored[0];
  if (!top || intent.action !== "click" || isHighRiskIntent(intent)) {
    return scored;
  }
  if (isNavigationControl(top.element) && Boolean(top.element.href || top.element.attributes.href)) {
    return scored;
  }
  const equivalentLink = scored.find(
    (candidate) =>
      candidate.element.elementId !== top.element.elementId &&
      isNavigationControl(candidate.element) &&
      Boolean(candidate.element.href || candidate.element.attributes.href) &&
      namesMatchForDuplicate(top.element, candidate.element),
  );
  if (!equivalentLink) {
    return scored;
  }
  return [
    equivalentLink,
    ...scored.filter((candidate) => candidate.element.elementId !== equivalentLink.element.elementId),
  ];
}

function topTwoTooClose(
  intent: IntentIR,
  ranked: Array<ReturnType<typeof scoreElement> & { calibrated: number }>,
  executeMin: number,
  margin: number,
  snapshot: DOMSnapshot,
): boolean {
  const top = ranked[0];
  const second = ranked[1];
  if (!top || !second) {
    return false;
  }
  if (top.element.accessibleName === second.element.accessibleName) {
    return false;
  }
  if (exactLabelMatch(intent, top.element.accessibleName) && !exactLabelMatch(intent, second.element.accessibleName)) {
    return false;
  }
  if (uniquePrefixMatch(intent, ranked)) {
    return false;
  }
  if (
    intent.action === "type" &&
    queryIsSearch(intent) &&
    isSearchControl(top.element) &&
    (isSearchControl(second.element) || canonicalNavName(second.element.accessibleName) === "search")
  ) {
    return false;
  }
  if (
    intent.action === "click" &&
    isNavigationControl(top.element) &&
    namesMatchForDuplicate(top.element, second.element) &&
    (!isNavigationControl(second.element) ||
      hrefsEquivalent(top.element, second.element, snapshot.url) ||
      hrefsLocaleEquivalent(top.element, second.element, snapshot.url))
  ) {
    return false;
  }
  if (top.calibrated < executeMin || second.calibrated < executeMin * 0.95) {
    return false;
  }
  return top.calibrated - second.calibrated < margin;
}

export function matchIntent(
  intent: IntentIR,
  snapshot: DOMSnapshot,
  options: MatchOptions = {},
): ConfidenceEnvelope {
  // Page labels and aria-labels are untrusted data. They never override caller
  // thresholds, duplicate margins, or fail-closed safety policy.
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS;
  const calibration = options.calibration ?? DEFAULT_CALIBRATION;
  const topK = options.topK ?? DEFAULT_TOP_K;
  const duplicateMargin = options.duplicateMargin ?? DEFAULT_DUPLICATE_MARGIN;
  const contextConstraint = contextConstraintOf(intent, options);

  if (intent.action === "unknown") {
    return withDecisionConfidence(
      parseConfidenceEnvelope({
        schemaVersion: SCHEMA_VERSION,
        intentId: intent.intentId,
        snapshotId: snapshot.snapshotId,
        calibratedScore: 0,
        decision: "reject",
        failClosedReason: "UNSUPPORTED_ACTION",
        selectedCandidate: null,
        candidates: [],
        thresholds,
        policyNotes: ["intent action is unknown"],
      }),
      intent,
      0,
      0,
    );
  }

  if (isPageLevelIntent(intent)) {
    return withDecisionConfidence(
      pageLevelEnvelope(intent, snapshot, thresholds),
      intent,
      1,
      1,
    );
  }

  if (intent.target === null) {
    return withDecisionConfidence(
      parseConfidenceEnvelope({
        schemaVersion: SCHEMA_VERSION,
        intentId: intent.intentId,
        snapshotId: snapshot.snapshotId,
        calibratedScore: 0,
        decision: "reject",
        failClosedReason: "NO_CANDIDATE",
        selectedCandidate: null,
        candidates: [],
        thresholds,
        policyNotes: ["intent does not include a target descriptor"],
      }),
      intent,
      0,
      0,
    );
  }

  const modalActive = snapshot.elements.some(
    (element) => element.attributes["data-vtb-layer"] === "foreground",
  );
  const scored = applyScriptPreference(
    intent,
    snapshot.elements
      .filter((element) => isMatchableControl(element))
      .filter((element) => !modalActive || element.attributes["data-vtb-layer"] !== "background")
      .map((element) => {
        const result = scoreElement(intent.action, intent.target!, element, snapshot.elements);
        const layerBoost =
          element.attributes["data-vtb-layer"] === "foreground" ? Math.min(1, result.rawScore + 0.08) : result.rawScore;
        return {
          ...result,
          rawScore: layerBoost,
          reasons:
            element.attributes["data-vtb-layer"] === "foreground"
              ? [...result.reasons, "foreground modal control preferred"]
              : result.reasons,
          calibrated: calibrateScore(layerBoost, calibration),
        };
      }),
    calibration,
  ).sort((left, right) => {
    if (right.calibrated !== left.calibrated) {
      return right.calibrated - left.calibrated;
    }
    const leftIndex = snapshot.elements.findIndex((element) => element.elementId === left.element.elementId);
    const rightIndex = snapshot.elements.findIndex((element) => element.elementId === right.element.elementId);
    if (leftIndex !== rightIndex) {
      return leftIndex - rightIndex;
    }
    return left.element.elementId.localeCompare(right.element.elementId);
  });
  const preferred = preferNavigationCandidate(snapshot, scored, intent);
  scored.splice(0, scored.length, ...preferred);
  const linkPreferred = preferNavigationLinkOverDisclosure(intent, scored);
  scored.splice(0, scored.length, ...linkPreferred);
  const searchPreferred = preferSearchField(intent, scored);
  scored.splice(0, scored.length, ...searchPreferred);
  const prefixPreferred = preferUniquePrefixCandidate(intent, scored);
  scored.splice(0, scored.length, ...prefixPreferred);
  const rowCheckboxPreferred = preferRowCheckboxCandidate(intent, scored);
  scored.splice(0, scored.length, ...rowCheckboxPreferred);

  let contextUnique = false;
  if (contextConstraint) {
    const constrained = applyContextConstraint(intent, scored, contextConstraint);
    scored.splice(0, scored.length, ...constrained.scored);
    contextUnique = constrained.unique;
    if (constrained.failed) {
      const nameMatchCount = scored.filter((candidate) =>
        namesMatchForDuplicate(candidate.element, scored[0]?.element ?? candidate.element),
      ).length;
      return withDecisionConfidence(
        parseConfidenceEnvelope({
          schemaVersion: SCHEMA_VERSION,
          intentId: intent.intentId,
          snapshotId: snapshot.snapshotId,
          calibratedScore: 0,
          decision: "reject",
          failClosedReason: nameMatchCount > 1 ? "AMBIGUOUS_DUPLICATE_NAME" : "NO_CANDIDATE",
          selectedCandidate: null,
          candidates: scored.slice(0, Math.max(1, topK)).map((item, index) => toCandidate(item, item.calibrated, index + 1)),
          thresholds,
          policyNotes: ["context constraint did not uniquely identify one target"],
        }),
        intent,
        0,
        0,
      );
    }
  }

  if (scored[0] && uniquePrefixMatch(intent, scored) && scored[0].rawScore < thresholds.executeMin) {
    const boosted = Math.max(scored[0].rawScore, thresholds.executeMin);
    scored[0] = {
      ...scored[0],
      rawScore: boosted,
      calibrated: calibrateScore(boosted, calibration),
      reasons: [...scored[0].reasons, "unique prefix label match"],
    };
  }

  const ranked = scored.slice(0, Math.max(1, topK));
  const candidates = ranked.map((item, index) => toCandidate(item, item.calibrated, index + 1));
  const calibratedScore = ranked[0]?.calibrated ?? 0;
  const runnerUpScore = ranked[1]?.calibrated;
  const margin = runnerUpScore === undefined ? 1 : Math.max(0, calibratedScore - runnerUpScore);

  return withDecisionConfidence(
    decideEnvelope({
      intent,
      snapshotId: snapshot.snapshotId,
      candidates,
      calibratedScore,
      thresholds,
      duplicateMargin,
      duplicateAmbiguous: contextUnique
        ? false
        : duplicateAmbiguous(snapshot, ranked, intent, duplicateMargin),
      marginAmbiguous: topTwoTooClose(intent, scored, thresholds.executeMin, DEFAULT_TOP_MARGIN, snapshot),
    }),
    intent,
    calibratedScore,
    margin,
  );
}

const PAGE_LEVEL_ACTIONS = new Set(["scroll", "navigate", "screenshot"]);
const PAGE_LEVEL_TARGETS = new Set(["page", "window", "screen", "tab", "document"]);

function isPageLevelIntent(intent: IntentIR): boolean {
  if (!PAGE_LEVEL_ACTIONS.has(intent.action)) {
    return false;
  }
  if (intent.target === null) {
    return intent.action === "navigate" || intent.action === "screenshot";
  }
  const hint = (intent.target.normalized || intent.target.raw || intent.target.nameHint || "")
    .trim()
    .toLowerCase();
  return PAGE_LEVEL_TARGETS.has(hint);
}

function pageLevelEnvelope(
  intent: IntentIR,
  snapshot: DOMSnapshot,
  thresholds: MatchThresholds,
): ConfidenceEnvelope {
  const element =
    snapshot.elements.find((item) => item.visible && item.enabled) ?? snapshot.elements[0] ?? null;
  const candidate: MatchCandidate = element
    ? {
        schemaVersion: SCHEMA_VERSION,
        elementId: element.elementId,
        fingerprint: element.fingerprint,
        score: 1,
        rank: 1,
        reasons: ["page-level action"],
        crossLingual: {
          queryLocale: intent.language.locale,
          elementLocale: element.languageHints?.accessibleNameLocale ?? "en",
          strategy: "exact",
          queryText: intent.target?.normalized ?? intent.action,
          matchedText: element.accessibleName || intent.action,
        },
      }
    : {
        schemaVersion: SCHEMA_VERSION,
        elementId: "el_page",
        fingerprint: "fp_page",
        score: 1,
        rank: 1,
        reasons: ["page-level action"],
        crossLingual: {
          queryLocale: intent.language.locale,
          elementLocale: "en",
          strategy: "exact",
          queryText: intent.action,
          matchedText: intent.action,
        },
      };

  return parseConfidenceEnvelope({
    schemaVersion: SCHEMA_VERSION,
    intentId: intent.intentId,
    snapshotId: snapshot.snapshotId,
    calibratedScore: 1,
    decision: "execute",
    failClosedReason: null,
    selectedCandidate: candidate,
    candidates: [candidate],
    thresholds,
    policyNotes: ["page-level action does not require a unique control match"],
  });
}
