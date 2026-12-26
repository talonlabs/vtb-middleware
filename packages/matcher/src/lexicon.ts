import { cleanTargetHint } from "./asr-normalize.js";
import { compactCjk, isCjkCodePoint, normalizeText, splitScriptRuns } from "./normalize.js";

export interface LexiconEntry {
  id: string;
  english: readonly string[];
  chinese: readonly string[];
}

/**
 * Built-in English/Chinese action and control labels.
 * Chinese strings are stored as Unicode escapes so source files stay English-only
 * under the repository language policy.
 */
export const ACTION_LEXICON: readonly LexiconEntry[] = [
  {
    id: "submit",
    english: ["submit", "send", "send it", "confirm submit"],
    chinese: ["\u63d0\u4ea4", "\u786e\u8ba4\u63d0\u4ea4", "\u53d1\u9001"],
  },
  {
    id: "login",
    english: ["sign in", "signin", "log in", "login", "log on"],
    chinese: ["\u767b\u5f55", "\u767b\u9646", "\u767b\u5165"],
  },
  {
    id: "search",
    english: ["search", "find", "look up", "query"],
    chinese: ["\u641c\u7d22", "\u67e5\u627e", "\u67e5\u8be2"],
  },
  {
    id: "query",
    english: ["query"],
    chinese: ["\u67e5\u8be2"],
  },
  {
    id: "settings",
    english: ["settings", "setting", "preferences", "options", "config"],
    chinese: ["\u8bbe\u7f6e", "\u8bbe\u5b9a", "\u504f\u597d\u8bbe\u7f6e", "\u9009\u9879"],
  },
  {
    id: "cancel",
    english: ["cancel", "dismiss", "close"],
    chinese: ["\u53d6\u6d88", "\u5173\u95ed"],
  },
  {
    id: "save",
    english: ["save", "store"],
    chinese: ["\u4fdd\u5b58", "\u50a8\u5b58"],
  },
  {
    id: "edit",
    english: ["edit", "modify"],
    chinese: ["\u7f16\u8f91", "\u4fee\u6539"],
  },
  {
    id: "delete",
    english: ["delete", "erase", "remove this"],
    chinese: ["\u5220\u9664", "\u5220\u6389", "\u6e05\u6389"],
  },
  {
    id: "quantity",
    english: ["quantity", "qty", "amount"],
    chinese: ["\u6570\u91cf"],
  },
  {
    id: "notes",
    english: ["notes", "note", "comment"],
    chinese: ["\u5907\u6ce8", "\u6ce8\u91ca"],
  },
  {
    id: "remove",
    english: ["remove"],
    chinese: ["\u79fb\u9664"],
  },
  {
    id: "confirm",
    english: ["confirm", "ok", "okay", "yes"],
    chinese: ["\u786e\u8ba4", "\u786e\u5b9a", "\u662f"],
  },
  {
    id: "next",
    english: ["next", "continue"],
    chinese: ["\u4e0b\u4e00\u6b65", "\u7ee7\u7eed"],
  },
  {
    id: "back",
    english: ["back", "previous", "go back"],
    chinese: ["\u8fd4\u56de", "\u4e0a\u4e00\u6b65", "\u56de\u53bb"],
  },
  {
    id: "email",
    english: ["email", "e-mail", "mail"],
    chinese: ["\u90ae\u7bb1", "\u7535\u5b50\u90ae\u4ef6", "\u90ae\u4ef6", "\u7535\u5b50\u90ae\u7bb1"],
  },
  {
    id: "password",
    english: ["password", "passcode", "secret code"],
    chinese: ["\u5bc6\u7801", "\u53e3\u4ee4"],
  },
  {
    id: "username",
    english: ["username", "user name", "account"],
    chinese: ["\u7528\u6237\u540d", "\u8d26\u53f7", "\u5e10\u53f7", "\u8d26\u6237"],
  },
  {
    id: "home",
    english: ["home", "homepage", "home page"],
    chinese: ["\u9996\u9875", "\u4e3b\u9875"],
  },
  {
    id: "help",
    english: ["help", "support"],
    chinese: ["\u5e2e\u52a9", "\u652f\u6301"],
  },
  {
    id: "dashboard",
    english: ["dashboard", "overview"],
    chinese: ["\u4eea\u8868\u76d8", "\u4eea\u8868\u677f"],
  },
  {
    id: "reports",
    english: ["reports", "report"],
    chinese: ["\u62a5\u544a", "\u62a5\u8868"],
  },
  {
    id: "profile",
    english: ["profile", "personal profile", "account profile"],
    chinese: ["\u4e2a\u4eba\u8d44\u6599", "\u4e2a\u4eba\u4fe1\u606f", "\u8d44\u6599"],
  },
  {
    id: "notifications",
    english: ["notifications", "notification", "alerts"],
    chinese: ["\u901a\u77e5", "\u63d0\u9192"],
  },
  {
    id: "full_name",
    english: ["full name"],
    chinese: ["\u59d3\u540d"],
  },
  {
    id: "name",
    english: ["name"],
    chinese: ["\u540d\u79f0", "\u540d\u5b57"],
  },
  {
    id: "nickname",
    english: ["nickname", "nick name"],
    chinese: ["\u6635\u79f0"],
  },
  {
    id: "country",
    english: ["country", "region"],
    chinese: ["\u56fd\u5bb6", "\u5730\u533a"],
  },
  {
    id: "department",
    english: ["department", "dept"],
    chinese: ["\u90e8\u95e8"],
  },
  {
    id: "reset",
    english: ["reset"],
    chinese: ["\u91cd\u7f6e"],
  },
  {
    id: "sort",
    english: ["sort", "sort by", "order by"],
    chinese: ["\u6392\u5e8f"],
  },
  {
    id: "price",
    english: ["price", "cost"],
    chinese: ["\u4ef7\u683c"],
  },
  {
    id: "filter",
    english: ["filter", "filters"],
    chinese: ["\u7b5b\u9009", "\u8fc7\u6ee4"],
  },
  {
    id: "status",
    english: ["status", "state"],
    chinese: ["\u72b6\u6001"],
  },
  {
    id: "apply",
    english: ["apply"],
    chinese: ["\u5e94\u7528"],
  },
  {
    id: "stock",
    english: ["in stock", "stock", "available"],
    chinese: ["\u6709\u8d27", "\u5e93\u5b58"],
  },
  {
    id: "grid",
    english: ["grid view", "grid"],
    chinese: ["\u7f51\u683c\u89c6\u56fe", "\u7f51\u683c"],
  },
  {
    id: "list",
    english: ["list view", "list"],
    chinese: ["\u5217\u8868\u89c6\u56fe", "\u5217\u8868"],
  },
  {
    id: "review",
    english: ["review"],
    chinese: ["\u5ba1\u6838", "\u5ba1\u9605"],
  },
  {
    id: "order",
    english: ["order"],
    chinese: ["\u8ba2\u5355"],
  },
  {
    id: "changes",
    english: ["changes", "change"],
    chinese: ["\u66f4\u6539", "\u53d8\u66f4"],
  },
  {
    id: "details",
    english: ["details", "detail"],
    chinese: ["\u8be6\u60c5", "\u8be6\u7ec6"],
  },
  {
    id: "item",
    english: ["item"],
    chinese: ["\u9879\u76ee", "\u6761\u76ee"],
  },
  {
    id: "pay",
    english: ["pay", "pay now", "payment", "checkout", "complete purchase"],
    chinese: ["\u652f\u4ed8", "\u7acb\u5373\u652f\u4ed8", "\u4ed8\u6b3e", "\u53bb\u4ed8\u6b3e", "\u7ed3\u8d26"],
  },
  {
    id: "transfer",
    english: ["transfer", "transfer funds", "wire"],
    chinese: ["\u8f6c\u8d26", "\u8f6c\u8d26\u6c47\u6b3e"],
  },
  {
    id: "funds",
    english: ["funds"],
    chinese: ["\u8d44\u91d1", "\u6b3e\u9879"],
  },
  {
    id: "export",
    english: ["export"],
    chinese: ["\u5bfc\u51fa"],
  },
  {
    id: "archive",
    english: ["archive"],
    chinese: ["\u5f52\u6863", "\u6863\u6848"],
  },
  {
    id: "invite",
    english: ["invite", "in-bite", "in bite", "inbite", "open invite"],
    chinese: ["\u9080\u8bf7"],
  },
  {
    id: "auditor",
    english: ["auditor"],
    chinese: ["\u5ba1\u8ba1\u5458", "\u5ba1\u8ba1"],
  },
  {
    id: "publish",
    english: ["publish"],
    chinese: ["\u53d1\u5e03"],
  },
  {
    id: "draft",
    english: ["draft"],
    chinese: ["\u8349\u7a3f"],
  },
  {
    id: "cart",
    english: ["add to cart", "add to bag", "put in cart", "cart", "bag", "open cart"],
    chinese: [
      "\u52a0\u5165\u8d2d\u7269\u8f66",
      "\u653e\u8fdb\u8d2d\u7269\u8f66",
      "\u52a0\u5230\u8d2d\u7269\u888b",
      "\u8d2d\u7269\u8f66",
      "\u8d2d\u7269\u888b",
    ],
  },
  {
    id: "refresh",
    english: ["refresh", "refresh board", "rebuild frame"],
    chinese: ["\u5237\u65b0", "\u91cd\u65b0\u52a0\u8f7d"],
  },
  {
    id: "billing",
    english: ["billing", "billing tab"],
    chinese: ["\u8d26\u5355", "\u8ba1\u8d39"],
  },
];

const STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "by",
  "of",
  "for",
  "in",
  "on",
  "into",
  "please",
  "button",
  "field",
  "link",
  "control",
  "now",
  "it",
  "this",
  "that",
  "um",
  "uh",
  "hmm",
  "like",
  "wait",
  "\u8bf7",
  "\u7684",
  "\u4e86",
  "\u6309",
  "\u4e2d",
  "\u91cc",
  "\u6309\u94ae",
  "\u6846",
  "\u4e00\u4e0b",
  "\u55ef",
  "\u5443",
  "\u554a",
  "\u5427",
  "\u5462",
  "\u90a3\u4e2a",
  "\u8fd9\u4e2a",
  "\u5e2e\u6211",
  "\u7ed9\u6211",
]);

const ACTION_FILLERS = new Set([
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
  "look",
  "\u70b9\u51fb",
  "\u70b9\u4e00\u4e0b",
  "\u70b9",
  "\u8f93\u5165",
  "\u586b\u5199",
  "\u9009\u62e9",
  "\u6253\u5f00",
]);

interface PhraseHit {
  surface: string;
  compact: string;
  id: string;
}

const INDEX = buildIndex(ACTION_LEXICON);
const PHRASES = buildPhrases(ACTION_LEXICON);
const PHRASES_BY_FIRST_CHAR = indexPhrasesByFirstChar(PHRASES);
const ENGLISH_PHRASES_BY_FIRST_WORD = indexEnglishPhrases(PHRASES);
const CONCEPT_CACHE = new Map<string, string[]>();
const CONCEPT_CACHE_LIMIT = 2048;

function keysFor(term: string): string[] {
  const normalized = normalizeText(term);
  const compact = compactCjk(term);
  return [...new Set([normalized, compact].filter((value) => value.length > 0))];
}

function buildIndex(entries: readonly LexiconEntry[]): Map<string, LexiconEntry> {
  const index = new Map<string, LexiconEntry>();
  for (const entry of entries) {
    for (const term of [...entry.english, ...entry.chinese]) {
      for (const key of keysFor(term)) {
        if (!index.has(key)) {
          index.set(key, entry);
        }
      }
    }
  }
  return index;
}

function buildPhrases(entries: readonly LexiconEntry[]): PhraseHit[] {
  const phrases: PhraseHit[] = [];
  for (const entry of entries) {
    for (const term of [...entry.english, ...entry.chinese]) {
      const surface = normalizeText(term);
      const compact = compactCjk(term);
      if (surface.length === 0 && compact.length === 0) {
        continue;
      }
      phrases.push({
        surface: surface.length > 0 ? surface : compact,
        compact: compact.length > 0 ? compact : surface,
        id: entry.id,
      });
    }
  }
  phrases.sort((left, right) => right.compact.length - left.compact.length || right.surface.length - left.surface.length);
  return phrases;
}

function indexPhrasesByFirstChar(phrases: readonly PhraseHit[]): Map<string, PhraseHit[]> {
  const index = new Map<string, PhraseHit[]>();
  for (const phrase of phrases) {
    const first = phrase.compact[0];
    if (!first) {
      continue;
    }
    const bucket = index.get(first);
    if (bucket) {
      bucket.push(phrase);
    } else {
      index.set(first, [phrase]);
    }
  }
  return index;
}

function indexEnglishPhrases(phrases: readonly PhraseHit[]): Map<string, Array<{ id: string; parts: string[] }>> {
  const index = new Map<string, Array<{ id: string; parts: string[] }>>();
  for (const phrase of phrases) {
    const parts = phrase.surface.split(" ").filter(Boolean);
    const first = parts[0];
    if (!first || /[\u3400-\u9fff]/.test(first)) {
      continue;
    }
    const bucket = index.get(first);
    const item = { id: phrase.id, parts };
    if (bucket) {
      bucket.push(item);
    } else {
      index.set(first, [item]);
    }
  }
  for (const bucket of index.values()) {
    bucket.sort((left, right) => right.parts.length - left.parts.length);
  }
  return index;
}

export function lookupLexicon(term: string, options: { cleanHint?: boolean } = {}): LexiconEntry | undefined {
  for (const key of keysFor(term)) {
    const hit = INDEX.get(key);
    if (hit) {
      return hit;
    }
  }
  if (options.cleanHint === false) {
    return undefined;
  }
  const cleaned = cleanTargetHint(term);
  if (cleaned.length > 0 && cleaned !== normalizeText(term)) {
    for (const key of keysFor(cleaned)) {
      const hit = INDEX.get(key);
      if (hit) {
        return hit;
      }
    }
  }
  return undefined;
}

function englishPhraseContained(label: string, phrase: string): boolean {
  const normalizedLabel = normalizeText(label);
  const normalizedPhrase = normalizeText(phrase);
  if (normalizedLabel.length === 0 || normalizedPhrase.length === 0) {
    return false;
  }
  if (normalizedLabel === normalizedPhrase) {
    return true;
  }
  return (
    normalizedLabel.startsWith(`${normalizedPhrase} `) ||
    normalizedLabel.endsWith(` ${normalizedPhrase}`) ||
    normalizedLabel.includes(` ${normalizedPhrase} `)
  );
}

export function containedLexiconEntry(label: string): LexiconEntry | undefined {
  const exact = lookupLexicon(label, { cleanHint: false });
  if (exact) {
    return exact;
  }
  const compact = compactCjk(label);
  for (const entry of ACTION_LEXICON) {
    for (const phrase of entry.english) {
      if (englishPhraseContained(label, phrase)) {
        return entry;
      }
    }
    for (const phrase of entry.chinese) {
      const compactPhrase = compactCjk(phrase);
      if (compactPhrase.length > 0 && compact.includes(compactPhrase)) {
        return entry;
      }
    }
  }
  return undefined;
}

function isFiller(token: string): boolean {
  return STOPWORDS.has(token) || ACTION_FILLERS.has(token);
}

function matchPhraseAt(compact: string, offset: number): PhraseHit | undefined {
  const first = compact[offset];
  if (!first) {
    return undefined;
  }
  const bucket = PHRASES_BY_FIRST_CHAR.get(first) ?? [];
  for (const phrase of bucket) {
    if (phrase.compact.length === 0) {
      continue;
    }
    if (compact.startsWith(phrase.compact, offset)) {
      return phrase;
    }
  }
  return undefined;
}

function matchEnglishPhrase(words: readonly string[], index: number): { id: string; length: number } | undefined {
  const first = words[index];
  if (!first) {
    return undefined;
  }
  const bucket = ENGLISH_PHRASES_BY_FIRST_WORD.get(first) ?? [];
  for (const phrase of bucket) {
    if (index + phrase.parts.length > words.length) {
      continue;
    }
    let matched = true;
    for (let offset = 0; offset < phrase.parts.length; offset += 1) {
      if (words[index + offset] !== phrase.parts[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return { id: phrase.id, length: phrase.parts.length };
    }
  }
  return undefined;
}

/**
 * Map a label or query onto language-stable concept ids using longest
 * lexicon phrases, after dropping action verbs and UI filler words.
 */
export function extractConcepts(term: string, options: { cleanHint?: boolean } = {}): string[] {
  const cleanHint = options.cleanHint !== false;
  const cacheKey = cleanHint ? term : `\0label:${term}`;
  const cached = CONCEPT_CACHE.get(cacheKey);
  if (cached) {
    return cached;
  }
  const concepts: string[] = [];
  const cleaned = cleanHint ? cleanTargetHint(term) : normalizeText(term);
  const runs = splitScriptRuns(cleaned.length > 0 ? cleaned : term);
  let runIndex = 0;
  while (runIndex < runs.length) {
    const run = runs[runIndex] ?? "";
    const codePoint = run.codePointAt(0) ?? 0;
    const isCjk = isCjkCodePoint(codePoint);

    if (!isCjk) {
      const words: string[] = [];
      while (runIndex < runs.length) {
        const next = runs[runIndex] ?? "";
        const nextPoint = next.codePointAt(0) ?? 0;
        if (next.length === 0 || isCjkCodePoint(nextPoint)) {
          break;
        }
        words.push(...next.split(" ").filter(Boolean));
        runIndex += 1;
      }
      let index = 0;
      while (index < words.length) {
        const phrase = matchEnglishPhrase(words, index);
        if (phrase) {
          concepts.push(phrase.id);
          index += phrase.length;
          continue;
        }
        const word = words[index] ?? "";
        if (isFiller(word)) {
          index += 1;
          continue;
        }
        concepts.push(word);
        index += 1;
      }
      continue;
    }

    let offset = 0;
    while (offset < run.length) {
      const phrase = matchPhraseAt(run, offset);
      if (phrase) {
        concepts.push(phrase.id);
        offset += phrase.compact.length;
        continue;
      }
      const remaining = run.slice(offset);
      let skipped = false;
      const fillers = [...STOPWORDS, ...ACTION_FILLERS].sort((left, right) => right.length - left.length);
      for (const filler of fillers) {
        if (filler.length > 0 && remaining.startsWith(filler) && isCjkCodePoint(filler.codePointAt(0) ?? 0)) {
          offset += filler.length;
          skipped = true;
          break;
        }
      }
      if (skipped) {
        continue;
      }
      concepts.push(run[offset] ?? "");
      offset += 1;
    }
    runIndex += 1;
  }
  const unique = concepts.filter((concept) => concept.length > 0);
  if (CONCEPT_CACHE.size >= CONCEPT_CACHE_LIMIT) {
    CONCEPT_CACHE.clear();
  }
  CONCEPT_CACHE.set(cacheKey, unique);
  return unique;
}

export function expandSynonyms(term: string): string[] {
  const synonyms = new Set<string>(keysFor(term));
  const entry = lookupLexicon(term);
  const concepts = extractConcepts(term);

  const addEntry = (item: LexiconEntry) => {
    for (const synonym of [...item.english, ...item.chinese]) {
      for (const key of keysFor(synonym)) {
        synonyms.add(key);
      }
    }
  };

  if (entry) {
    addEntry(entry);
  }

  for (const concept of concepts) {
    const conceptEntry = ACTION_LEXICON.find((item) => item.id === concept);
    if (conceptEntry) {
      addEntry(conceptEntry);
    }
  }

  if (!entry) {
    const tokens = normalizeText(term).split(" ").filter(Boolean);
    for (const token of tokens) {
      const tokenEntry = lookupLexicon(token);
      if (tokenEntry) {
        addEntry(tokenEntry);
      }
    }
    const compact = compactCjk(term);
    for (const item of ACTION_LEXICON) {
      for (const chinese of item.chinese) {
        const compactChinese = compactCjk(chinese);
        if (compactChinese.length > 0 && compact.includes(compactChinese)) {
          addEntry(item);
        }
      }
    }
  }

  return [...synonyms];
}

export function areCrossLingualSynonyms(left: string, right: string): boolean {
  const leftEntry = lookupLexicon(left);
  const rightEntry = lookupLexicon(right);
  if (leftEntry && rightEntry && leftEntry.id === rightEntry.id) {
    return true;
  }
  const leftConcepts = new Set(extractConcepts(left));
  const rightConcepts = extractConcepts(right);
  if (
    leftConcepts.size > 0 &&
    rightConcepts.length > 0 &&
    rightConcepts.every((concept) => leftConcepts.has(concept)) &&
    [...leftConcepts].every((concept) => rightConcepts.includes(concept))
  ) {
    return true;
  }
  const leftExpanded = new Set(expandSynonyms(left));
  return expandSynonyms(right).some((item) => leftExpanded.has(item));
}
