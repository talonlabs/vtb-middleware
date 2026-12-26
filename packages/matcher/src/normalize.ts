const PUNCTUATION = /[^\p{L}\p{N}\s]+/gu;

const CJK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
];

export function isCjkCodePoint(codePoint: number): boolean {
  for (const [start, end] of CJK_RANGES) {
    if (codePoint >= start && codePoint <= end) {
      return true;
    }
  }
  return false;
}

export function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(PUNCTUATION, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Split mixed Latin/CJK strings into script runs, then into Latin words and
 * contiguous CJK spans. `"click\u63d0\u4ea4"` becomes `["click", "\u63d0\u4ea4"]`.
 */
export function splitScriptRuns(value: string): string[] {
  const normalized = normalizeText(value);
  if (normalized.length === 0) {
    return [];
  }

  const runs: string[] = [];
  let current = "";
  let currentKind: "latin" | "cjk" | null = null;

  const flush = () => {
    if (current.length > 0) {
      runs.push(current);
      current = "";
    }
  };

  for (const character of normalized) {
    if (/\s/.test(character)) {
      flush();
      currentKind = null;
      continue;
    }
    const codePoint = character.codePointAt(0) ?? 0;
    const kind: "latin" | "cjk" = isCjkCodePoint(codePoint) ? "cjk" : "latin";
    if (currentKind && currentKind !== kind) {
      flush();
    }
    currentKind = kind;
    current += character;
  }
  flush();
  return runs;
}

export function tokenize(value: string): string[] {
  const tokens: string[] = [];
  for (const run of splitScriptRuns(value)) {
    const codePoint = run.codePointAt(0) ?? 0;
    if (isCjkCodePoint(codePoint)) {
      tokens.push(run);
      continue;
    }
    tokens.push(run);
  }
  return tokens;
}

export function compactCjk(value: string): string {
  return splitScriptRuns(value).join("");
}

export function cjkCharacters(value: string): string[] {
  const chars: string[] = [];
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (isCjkCodePoint(codePoint)) {
      chars.push(character);
    }
  }
  return chars;
}
