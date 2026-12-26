import type { Locale } from "@talonlabs/protocol";

const CJK_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

export function containsCjk(text: string): boolean {
  return CJK_PATTERN.test(text);
}

export function containsLatinLetter(text: string): boolean {
  return /[A-Za-z]/.test(text);
}

export function detectLocale(text: string): Locale | undefined {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return undefined;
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
  return undefined;
}
