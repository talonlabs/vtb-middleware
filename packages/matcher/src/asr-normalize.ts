import { isCjkCodePoint, normalizeText } from "./normalize.js";

const EN_LEADING_FILLERS = [
  "could you please",
  "can you please",
  "would you please",
  "go ahead and",
  "i mean",
  "you know",
  "could you",
  "can you",
  "would you",
  "please",
  "kindly",
  "just",
  "okay",
  "ok",
  "well",
  "hey",
  "wait",
  "hmm",
  "huh",
  "umm",
  "um",
  "uh",
  "er",
  "ah",
  "oh",
  "so",
  "like",
  "basically",
  "actually",
  "literally",
];

const EN_TRAILING_FILLERS = [
  "thank you",
  "thanks",
  "please",
  "i mean",
  "you know",
  "right now",
  "for me",
  "now",
  "right",
  "like",
];

const EN_TOKEN_FILLERS = new Set([
  "um",
  "uh",
  "umm",
  "er",
  "ah",
  "oh",
  "hmm",
  "huh",
  "mm",
  "mhm",
  "like",
  "please",
  "wait",
  "well",
  "okay",
  "ok",
  "just",
  "kindly",
  "basically",
  "actually",
  "literally",
  "now",
]);

const EN_ACTION_VERBS = [
  "look up",
  "click on",
  "tap on",
  "press on",
  "click",
  "tap",
  "press",
  "type",
  "enter",
  "fill",
  "select",
  "choose",
  "open",
  "hit",
  "find",
  "search",
];

const ZH_LEADING_FILLERS = [
  "\u9ebb\u70e6\u4f60",
  "\u80fd\u4e0d\u80fd",
  "\u53ef\u4e0d\u53ef\u4ee5",
  "\u9ebb\u70e6",
  "\u5e2e\u6211",
  "\u7ed9\u6211",
  "\u90a3\u4e2a",
  "\u8fd9\u4e2a",
  "\u5c31\u662f",
  "\u8bf7",
  "\u55ef",
  "\u5443",
  "\u554a",
  "\u54e6",
  "\u5662",
  "\u8bf6",
];

const ZH_TRAILING_FILLERS = [
  "\u4e00\u4e0b",
  "\u5427",
  "\u554a",
  "\u5462",
  "\u54e6",
  "\u5440",
  "\u5566",
  "\u561b",
  "\u54c8",
];

const ZH_ACTION_VERBS = [
  "\u70b9\u4e00\u4e0b",
  "\u70b9\u51fb",
  "\u8f93\u5165",
  "\u586b\u5199",
  "\u9009\u62e9",
  "\u6253\u5f00",
  "\u8fdb\u5165",
  "\u641c\u7d22",
  "\u67e5\u627e",
  "\u70b9",
];

const CORRECTION_MARKERS = [
  "know i mean",
  "know, i mean",
  "no i mean",
  "no, i mean",
  "i mean",
  "no wait",
  "wait no",
  "actually",
  "sorry",
];

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function stripLeadingPhrase(text: string, phrases: readonly string[]): string {
  let current = text;
  let changed = true;
  while (changed && current.length > 0) {
    changed = false;
    const lowered = current.toLowerCase();
    for (const phrase of phrases) {
      if (lowered === phrase) {
        return current;
      }
      if (lowered.startsWith(`${phrase} `) || (isCjkPhrase(phrase) && current.startsWith(phrase) && current.length > phrase.length)) {
        current = current.slice(phrase.length).trim();
        changed = true;
        break;
      }
    }
  }
  return current;
}

function stripTrailingPhrase(text: string, phrases: readonly string[]): string {
  let current = text;
  let changed = true;
  while (changed && current.length > 0) {
    changed = false;
    const lowered = current.toLowerCase();
    for (const phrase of phrases) {
      if (lowered === phrase) {
        return current;
      }
      if (lowered.endsWith(` ${phrase}`)) {
        current = current.slice(0, current.length - phrase.length).trim();
        changed = true;
        break;
      }
      if (isCjkPhrase(phrase) && current.endsWith(phrase) && current.length > phrase.length) {
        current = current.slice(0, current.length - phrase.length).trim();
        changed = true;
        break;
      }
    }
  }
  return current;
}

function isCjkPhrase(phrase: string): boolean {
  const codePoint = phrase.codePointAt(0) ?? 0;
  return isCjkCodePoint(codePoint);
}

function dropEnglishFillerTokens(text: string): string {
  const tokens = text.split(" ").filter(Boolean);
  if (tokens.length <= 1) {
    return text;
  }
  const kept = tokens.filter((token, index) => {
    if (!EN_TOKEN_FILLERS.has(token)) {
      return true;
    }
    const remaining = tokens.filter((item, itemIndex) => itemIndex !== index && !EN_TOKEN_FILLERS.has(item));
    return remaining.length === 0;
  });
  return kept.join(" ");
}

function collapseStutters(text: string): string {
  const tokens = text.split(" ").filter(Boolean);
  const collapsed: string[] = [];
  for (const token of tokens) {
    if (collapsed[collapsed.length - 1] !== token) {
      collapsed.push(token);
    }
  }
  let joined = collapsed.join(" ");
  joined = joined.replace(/([\u3400-\u9fff])\1+/g, "$1");
  return joined;
}

function stripActionVerbs(text: string): string {
  let current = text;
  const lowered = current.toLowerCase();
  for (const verb of EN_ACTION_VERBS) {
    if (lowered === verb) {
      return current;
    }
    if (lowered.startsWith(`${verb} `)) {
      const remainder = current.slice(verb.length).trim();
      if (remainder.length > 0) {
        current = remainder;
        break;
      }
    }
  }

  for (const verb of ZH_ACTION_VERBS) {
    if (current === verb) {
      return current;
    }
    if (current.startsWith(verb) && current.length > verb.length) {
      const remainder = current.slice(verb.length).trim();
      if (remainder.length > 0) {
        current = remainder;
        break;
      }
    }
  }
  return current;
}

function applyCorrection(text: string): string {
  const lowered = text.toLowerCase();
  for (const marker of CORRECTION_MARKERS) {
    const index = lowered.lastIndexOf(marker);
    if (index <= 0) {
      continue;
    }
    const after = text.slice(index + marker.length).trim();
    if (after.length > 0) {
      return after;
    }
  }
  return text;
}

function stripCjkFillers(text: string): string {
  let current = text;
  for (const filler of [...ZH_LEADING_FILLERS, ...ZH_TRAILING_FILLERS]) {
    if (filler.length === 0) {
      continue;
    }
    current = current.split(filler).join(" ");
  }
  return collapseWhitespace(current);
}

const CLEAN_CACHE = new Map<string, string>();
const CLEAN_CACHE_LIMIT = 2048;

/**
 * Normalize a noisy ASR or colloquial target hint into a matcher-ready label.
 * Hesitation sounds, polite wrappers, self-corrections, duplicate stutters,
 * and leftover action verbs are removed when a content label remains.
 */
export function cleanTargetHint(value: string): string {
  const cached = CLEAN_CACHE.get(value);
  if (cached !== undefined) {
    return cached;
  }
  const cleaned = cleanTargetHintUncached(value);
  if (CLEAN_CACHE.size >= CLEAN_CACHE_LIMIT) {
    CLEAN_CACHE.clear();
  }
  CLEAN_CACHE.set(value, cleaned);
  return cleaned;
}

function cleanTargetHintUncached(value: string): string {
  const normalized = normalizeText(value);
  if (normalized.length === 0) {
    return "";
  }

  let current = collapseStutters(normalized);
  current = applyCorrection(current);
  current = stripLeadingPhrase(current, EN_LEADING_FILLERS);
  current = stripTrailingPhrase(current, EN_TRAILING_FILLERS);
  current = stripLeadingPhrase(current, ZH_LEADING_FILLERS);
  current = stripTrailingPhrase(current, ZH_TRAILING_FILLERS);
  current = dropEnglishFillerTokens(current);
  current = stripCjkFillers(current);
  current = collapseStutters(current);
  current = stripActionVerbs(current);
  current = stripLeadingPhrase(current, EN_LEADING_FILLERS);
  current = stripTrailingPhrase(current, EN_TRAILING_FILLERS);
  current = stripLeadingPhrase(current, ZH_LEADING_FILLERS);
  current = stripTrailingPhrase(current, ZH_TRAILING_FILLERS);
  current = collapseWhitespace(current);
  return current.length > 0 ? current : normalized;
}

export function preferredMixedScript(value: string): "en" | "zh" | null {
  const normalized = normalizeText(value);
  if (normalized.length === 0) {
    return null;
  }
  const lowered = normalized.toLowerCase();
  for (const verb of EN_ACTION_VERBS) {
    if (lowered === verb || lowered.startsWith(`${verb} `) || lowered.includes(` ${verb} `)) {
      const hasCjk = [...normalized].some((character) => isCjkCodePoint(character.codePointAt(0) ?? 0));
      if (hasCjk) {
        return "en";
      }
    }
  }
  for (const verb of ZH_ACTION_VERBS) {
    if (normalized.startsWith(verb) || normalized.includes(verb)) {
      const hasLatin = /[a-z]/.test(lowered);
      if (hasLatin) {
        return "zh";
      }
    }
  }
  return null;
}
