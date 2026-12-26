import type { Locale } from "@talonlabs/protocol";

const CJK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
];

export function containsCjk(text: string): boolean {
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) {
      continue;
    }
    for (const [start, end] of CJK_RANGES) {
      if (codePoint >= start && codePoint <= end) {
        return true;
      }
    }
  }
  return false;
}

export function containsLatinLetter(text: string): boolean {
  return /[A-Za-z]/.test(text);
}

export function detectLocale(text: string): Locale | "unknown" {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return "unknown";
  }
  const cjk = containsCjk(trimmed);
  const latin = containsLatinLetter(trimmed);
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
