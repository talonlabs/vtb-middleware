import { cleanTargetHint } from "./asr-normalize.js";
import { containedLexiconEntry, extractConcepts, lookupLexicon } from "./lexicon.js";
import { isHeadSubtitleMatch, stripTrailingCounterBadge } from "./nav-label.js";
import { cjkCharacters, compactCjk, normalizeText, tokenize } from "./normalize.js";

/** Bounded Levenshtein for short ASR tokens. Returns Infinity when over budget. */
export function boundedEditDistance(left: string, right: string, maxDistance = 2): number {
  if (left === right) {
    return 0;
  }
  if (Math.abs(left.length - right.length) > maxDistance) {
    return Number.POSITIVE_INFINITY;
  }
  const rows = left.length + 1;
  const cols = right.length + 1;
  const prev = new Array<number>(cols);
  const curr = new Array<number>(cols);
  for (let j = 0; j < cols; j += 1) {
    prev[j] = j;
  }
  for (let i = 1; i < rows; i += 1) {
    curr[0] = i;
    let rowMin = curr[0] ?? 0;
    for (let j = 1; j < cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      const value = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
      curr[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > maxDistance) {
      return Number.POSITIVE_INFINITY;
    }
    for (let j = 0; j < cols; j += 1) {
      prev[j] = curr[j] ?? 0;
    }
  }
  const distance = prev[right.length] ?? Number.POSITIVE_INFINITY;
  return distance > maxDistance ? Number.POSITIVE_INFINITY : distance;
}

function maxEditBudget(tokenLength: number): number {
  if (tokenLength < 3) {
    return 0;
  }
  if (tokenLength < 6) {
    return 1;
  }
  return 2;
}

/** Common Whisper near-homophones for short UI labels (query-side only). */
const ASR_TOKEN_REWRITES: Readonly<Record<string, readonly string[]>> = {
  bite: ["invite"],
  inbite: ["invite"],
  "in-bite": ["invite"],
  invitee: ["invite"],
  card: ["cart"],
  car: ["cart"],
  port: ["board"],
  reface: ["refresh"],
  refrash: ["refresh"],
  refres: ["refresh"],
  input: ["invite"],
};

function expandAsrToken(token: string): string[] {
  const normalized = token.toLowerCase();
  const aliases = ASR_TOKEN_REWRITES[normalized];
  if (!aliases) {
    return [normalized];
  }
  return [normalized, ...aliases];
}

function tokensSoftMatch(queryToken: string, candidateToken: string): number {
  const leftOptions = expandAsrToken(queryToken);
  const right = candidateToken.toLowerCase();
  let best = 0;
  for (const left of leftOptions) {
    if (left === right) {
      return 1;
    }
    const budget = maxEditBudget(Math.max(left.length, right.length));
    if (budget === 0) {
      continue;
    }
    const distance = boundedEditDistance(left, right, budget);
    if (!Number.isFinite(distance)) {
      continue;
    }
    if (distance === 0) {
      return 1;
    }
    if (distance === 1) {
      best = Math.max(best, 0.9);
    } else if (distance === 2) {
      best = Math.max(best, 0.78);
    }
  }
  return best;
}

/**
 * Soft multi-token alignment: allow one (or a few) tokens to drift via edit
 * distance / homophone rewrite while others align exactly.
 */
export function softTokenAlignment(query: string, candidate: string): number {
  const queryTokens = tokenize(query).map((token) => token.toLowerCase());
  const candidateTokens = tokenize(candidate).map((token) => token.toLowerCase());
  if (queryTokens.length === 0 || candidateTokens.length === 0) {
    return 0;
  }

  // Compact join for hyphenated ASR like "in bite" vs "invite".
  const queryJoined = queryTokens.join("");
  const candidateJoined = candidateTokens.join("");
  if (expandAsrToken(queryJoined).some((option) => option === candidateJoined)) {
    return 0.94;
  }
  if (
    queryTokens.length >= 2 &&
    candidateTokens.length === 1 &&
    expandAsrToken(queryJoined).some((option) => option === candidateTokens[0])
  ) {
    return 0.93;
  }
  // Adjacent pair join: "open in bite" → try "inbite"/"in-bite" against "invite".
  for (let index = 0; index < queryTokens.length - 1; index += 1) {
    const pair = `${queryTokens[index]}${queryTokens[index + 1]}`;
    const pairDashed = `${queryTokens[index]}-${queryTokens[index + 1]}`;
    for (const candidateToken of candidateTokens) {
      if (
        expandAsrToken(pair).includes(candidateToken) ||
        expandAsrToken(pairDashed).includes(candidateToken) ||
        expandAsrToken(candidateToken).includes(pair)
      ) {
        const remainingQuery = queryTokens.filter((_, i) => i !== index && i !== index + 1);
        const remainingCandidate = candidateTokens.filter((token) => token !== candidateToken);
        // Leftover candidate tokens (e.g. "Send" in "Send Invite" vs query "in bite")
        // must not score like a full label match — that steals from "Open Invite".
        if (remainingQuery.length === 0 && remainingCandidate.length > 0) {
          return Math.min(0.78, 0.62 + 0.08 / remainingCandidate.length);
        }
        const rest =
          remainingQuery.length === 0
            ? 1
            : softTokenAlignment(remainingQuery.join(" "), remainingCandidate.join(" "));
        if (rest >= 0.7 || remainingQuery.length === 0) {
          return Math.min(0.95, 0.9 + rest * 0.05);
        }
      }
    }
  }

  let matched = 0;
  let softMatched = 0;
  const used = new Set<number>();
  for (const queryToken of queryTokens) {
    let bestIndex = -1;
    let bestScore = 0;
    for (let index = 0; index < candidateTokens.length; index += 1) {
      if (used.has(index)) {
        continue;
      }
      const score = tokensSoftMatch(queryToken, candidateTokens[index] ?? "");
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex >= 0 && bestScore >= 0.78) {
      used.add(bestIndex);
      matched += bestScore;
      if (bestScore < 1) {
        softMatched += 1;
      }
    }
  }

  if (matched === 0) {
    return 0;
  }
  const queryCoverage = matched / queryTokens.length;
  const candidateCoverage = matched / candidateTokens.length;
  const coverage = Math.min(queryCoverage, Math.max(candidateCoverage, queryCoverage * 0.85));

  // Prefer query coverage so cleaned hints like "card" still align to "open cart"
  // while requiring the candidate to share the distinctive content token.
  if (queryCoverage < 0.75) {
    return queryCoverage * 0.7;
  }
  if (softMatched > Math.max(1, Math.floor(queryTokens.length / 2))) {
    return coverage * 0.75;
  }

  // Multi-token ASR glue: "in bite" vs "invite" leaves an unmatched glue token.
  if (
    queryTokens.length === candidateTokens.length + 1 &&
    queryCoverage >= 2 / 3 &&
    candidateCoverage >= 0.9
  ) {
    return Math.min(0.95, 0.86 + candidateCoverage * 0.08);
  }

  return Math.min(0.96, 0.74 + queryCoverage * 0.22);
}

function bigrams(value: string): string[] {
  if (value.length < 2) {
    return value.length === 1 ? [value] : [];
  }
  const grams: string[] = [];
  for (let index = 0; index < value.length - 1; index += 1) {
    grams.push(value.slice(index, index + 2));
  }
  return grams;
}

export function diceCoefficient(left: string, right: string): number {
  if (left.length === 0 && right.length === 0) {
    return 1;
  }
  if (left.length === 0 || right.length === 0) {
    return 0;
  }
  if (left === right) {
    return 1;
  }
  const leftGrams = bigrams(left);
  const rightGrams = bigrams(right);
  if (leftGrams.length === 0 || rightGrams.length === 0) {
    return left === right ? 1 : 0;
  }
  const counts = new Map<string, number>();
  for (const gram of leftGrams) {
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  let overlap = 0;
  for (const gram of rightGrams) {
    const remaining = counts.get(gram) ?? 0;
    if (remaining > 0) {
      overlap += 1;
      counts.set(gram, remaining - 1);
    }
  }
  return (2 * overlap) / (leftGrams.length + rightGrams.length);
}

export function tokenOverlap(left: string, right: string): number {
  const leftTokens = new Set(tokenize(left));
  const rightTokens = new Set(tokenize(right));
  if (leftTokens.size === 0 && rightTokens.size === 0) {
    return 1;
  }
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      intersection += 1;
    }
  }
  return intersection / Math.max(leftTokens.size, rightTokens.size);
}

export interface TextMatch {
  score: number;
  strategy: "exact" | "normalized" | "translation" | "semantic" | "none";
  matchedText: string;
}

function conceptAlignment(queryConcepts: readonly string[], candidateConcepts: readonly string[]): number {
  if (queryConcepts.length === 0 || candidateConcepts.length === 0) {
    return 0;
  }

  const candidateSet = new Set(candidateConcepts);
  const querySet = new Set(queryConcepts);
  let intersection = 0;
  for (const concept of querySet) {
    if (candidateSet.has(concept)) {
      intersection += 1;
    }
  }
  if (intersection === 0) {
    return 0;
  }

  const queryCoverage = intersection / querySet.size;
  const candidateCoverage = intersection / candidateSet.size;
  if (queryCoverage === 1 && candidateCoverage === 1) {
    return 0.95;
  }
  if (queryCoverage === 1 && candidateCoverage >= 0.5) {
    return 0.78 + 0.12 * candidateCoverage;
  }
  if (queryCoverage >= 0.8 && candidateCoverage >= 0.5) {
    return 0.84;
  }
  return Math.max(queryCoverage, candidateCoverage) * 0.55;
}

function compareRawText(rawQuery: string, rawCandidate: string): TextMatch {
  const strippedQuery = stripTrailingCounterBadge(rawQuery);
  const strippedCandidate = stripTrailingCounterBadge(rawCandidate);
  if (strippedQuery === strippedCandidate || rawQuery === rawCandidate) {
    return { score: 0.99, strategy: "normalized", matchedText: rawCandidate };
  }

  const normalizedQuery = normalizeText(strippedQuery);
  const normalizedCandidate = normalizeText(strippedCandidate);
  if (normalizedQuery.length > 0 && normalizedQuery === normalizedCandidate) {
    return { score: 0.98, strategy: "normalized", matchedText: rawCandidate };
  }

  if (isHeadSubtitleMatch(strippedQuery, strippedCandidate) || isHeadSubtitleMatch(rawQuery, rawCandidate)) {
    return { score: 0.96, strategy: "normalized", matchedText: rawCandidate };
  }

  const shortToken = shortNavigationToken(normalizedQuery);
  if (
    shortToken &&
    (normalizedCandidate === shortToken ||
      normalizedCandidate.startsWith(`${shortToken} `) ||
      normalizedCandidate.startsWith(`${shortToken}:`))
  ) {
    return { score: 0.96, strategy: "normalized", matchedText: rawCandidate };
  }

  if (candidateIsQueryPrefix(normalizedQuery, normalizedCandidate)) {
    return { score: 0.94, strategy: "normalized", matchedText: rawCandidate };
  }

  const compactQuery = compactCjk(strippedQuery);
  const compactCandidate = compactCjk(strippedCandidate);
  if (compactQuery.length > 0 && compactQuery === compactCandidate) {
    return { score: 0.97, strategy: "normalized", matchedText: rawCandidate };
  }

  const queryEntry = lookupLexicon(strippedQuery) ?? lookupLexicon(normalizedQuery);
  const candidateExact =
    lookupLexicon(strippedCandidate, { cleanHint: false }) ?? lookupLexicon(normalizedCandidate, { cleanHint: false });
  const candidateContained = candidateExact ? undefined : containedLexiconEntry(strippedCandidate);
  const candidateEntry = candidateExact ?? candidateContained;
  if (queryEntry && candidateEntry && queryEntry.id === candidateEntry.id) {
    return {
      score: candidateExact ? 0.94 : 0.9,
      strategy: "translation",
      matchedText: rawCandidate,
    };
  }

  const softTokens = softTokenAlignment(normalizedQuery, normalizedCandidate);
  if (softTokens >= 0.9) {
    // Treat strong phonetic/homophone alignment like a normalized label match so
    // calibrated scores clear executeMin when the control is unique.
    return { score: Math.max(softTokens, 0.93), strategy: "normalized", matchedText: rawCandidate };
  }

  const queryConcepts = extractConcepts(strippedQuery);
  const candidateConcepts = extractConcepts(strippedCandidate, { cleanHint: false });
  const aligned = conceptAlignment(queryConcepts, candidateConcepts);
  if (aligned >= 0.84) {
    return { score: aligned, strategy: "translation", matchedText: rawCandidate };
  }
  const conceptOverlap = queryConcepts.some((concept) => candidateConcepts.includes(concept));
  if (
    queryConcepts.length > 0 &&
    candidateConcepts.length > 0 &&
    !conceptOverlap &&
    aligned === 0 &&
    softTokens < 0.78
  ) {
    const dice = diceCoefficient(normalizedQuery, normalizedCandidate);
    return {
      score: Math.min(0.34, dice * 0.5),
      strategy: "none",
      matchedText: rawCandidate,
    };
  }

  if (aligned >= 0.5) {
    return { score: aligned, strategy: "semantic", matchedText: rawCandidate };
  }

  if (
    conceptOverlap &&
    normalizedQuery.length > 0 &&
    (normalizedCandidate.includes(normalizedQuery) || normalizedQuery.includes(normalizedCandidate))
  ) {
    const ratio =
      Math.min(normalizedQuery.length, normalizedCandidate.length) /
      Math.max(normalizedQuery.length, normalizedCandidate.length);
    if (ratio >= 0.75) {
      return {
        score: Math.max(0.72, 0.7 + 0.25 * ratio),
        strategy: "semantic",
        matchedText: rawCandidate,
      };
    }
  }

  const queryCjk = cjkCharacters(strippedQuery).join("");
  const candidateCjk = cjkCharacters(strippedCandidate).join("");
  const dice = Math.max(
    diceCoefficient(normalizedQuery, normalizedCandidate),
    diceCoefficient(compactQuery, compactCandidate),
    queryCjk.length > 0 && candidateCjk.length > 0 ? diceCoefficient(queryCjk, candidateCjk) : 0,
  );
  const overlap = tokenOverlap(strippedQuery, strippedCandidate);
  const fuzzy = Math.max(dice, overlap, softTokens);
  if (fuzzy >= 0.45) {
    return { score: fuzzy * 0.9, strategy: "semantic", matchedText: rawCandidate };
  }
  return { score: Math.max(fuzzy * 0.5, aligned), strategy: "none", matchedText: rawCandidate };
}

function shortNavigationToken(value: string): string | null {
  if (!/^[a-z0-9]{2,5}$/.test(value)) {
    return null;
  }
  return value;
}

function candidateIsQueryPrefix(query: string, candidate: string): boolean {
  if (candidate.length < 2 || candidate.length > 32 || query.length <= candidate.length) {
    return false;
  }
  return query.startsWith(`${candidate} `) || query.startsWith(`${candidate}:`);
}

export function compareText(query: string, candidate: string): TextMatch {
  const originalQuery = query.trim();
  const rawCandidate = candidate.trim();
  if (originalQuery.length === 0 || rawCandidate.length === 0) {
    return { score: 0, strategy: "none", matchedText: rawCandidate };
  }
  if (originalQuery === rawCandidate) {
    return { score: 1, strategy: "exact", matchedText: rawCandidate };
  }

  const direct = compareRawText(originalQuery, rawCandidate);
  if (direct.score >= 0.97) {
    return direct;
  }

  const cleanedQuery = cleanTargetHint(originalQuery);
  if (cleanedQuery.length === 0 || cleanedQuery === originalQuery) {
    return direct;
  }
  const fallback = compareRawText(cleanedQuery, rawCandidate);
  if (fallback.score <= direct.score) {
    return direct;
  }
  // If cleaning dropped discriminative tokens (e.g. "Open" from "Open In-Bite"),
  // require those tokens to still soft-align with the candidate. Otherwise
  // "in bite" must not promote "Send Invite" over "Open Invite".
  const originalTokens = new Set(tokenize(normalizeText(originalQuery)).map((token) => token.toLowerCase()));
  const cleanedTokens = new Set(tokenize(normalizeText(cleanedQuery)).map((token) => token.toLowerCase()));
  const dropped = [...originalTokens].filter((token) => !cleanedTokens.has(token));
  if (dropped.length > 0) {
    const candidateTokens = tokenize(normalizeText(rawCandidate)).map((token) => token.toLowerCase());
    const droppedAligned = dropped.every((token) =>
      candidateTokens.some((candidateToken) => tokensSoftMatch(token, candidateToken) >= 0.9),
    );
    if (!droppedAligned) {
      return direct;
    }
  }
  // Keep leftover-verb matches usable, but below an intact label match such as
  // "Open Danger" versus a shorter "Danger" control.
  return {
    ...fallback,
    score: Math.min(fallback.score, 0.9),
  };
}

export function bestTextMatch(query: string, fields: readonly string[]): TextMatch {
  let best: TextMatch = { score: 0, strategy: "none", matchedText: "" };
  for (const field of fields) {
    const match = compareText(query, field);
    if (match.score > best.score) {
      best = match;
    }
  }
  return best;
}
