import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ComplexDomScenario } from "./complex-types.js";

export interface ComplexDomLexicon {
  utteranceTemplates: {
    en: Record<string, string>;
    zh: Record<string, string>;
    mixedZhVerbEnLabel: Record<string, string>;
    mixedEnVerbZhLabel: Record<string, string>;
  };
  labels: Record<string, { en: string; zh: string }>;
  rowLabels: { en: string[]; zh: string[] };
  titles: Record<ComplexDomScenario, { en: string; zh: string }>;
  typeValues: { en: string[]; zh: string[] };
  missing: { en: string; zh: string };
}

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function loadComplexDomLexicon(): ComplexDomLexicon {
  const raw = readFileSync(join(fixturesDir, "complex-dom-lexicon.json"), "utf8");
  return JSON.parse(raw) as ComplexDomLexicon;
}

export function labelFor(
  lexicon: ComplexDomLexicon,
  key: string,
  locale: "en" | "zh",
): string {
  const entry = lexicon.labels[key];
  if (!entry) {
    throw new Error(`Missing complex DOM label: ${key}`);
  }
  return entry[locale];
}
