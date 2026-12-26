import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TaskCategory } from "./types.js";

export interface PageLexicon {
  title: string;
  targets: string[];
  distractors: string[];
}

export interface SynthLexicon {
  actions: Record<string, { en: string; zh: string }>;
  utteranceTemplates: {
    en: Record<string, string>;
    zh: Record<string, string>;
    mixedZhVerbEnLabel: Record<string, string>;
    mixedEnVerbZhLabel: Record<string, string>;
  };
  pages: Record<TaskCategory, { en: PageLexicon; zh: PageLexicon }>;
  highRisk: { en: string[]; zh: string[] };
  missing: { en: string[]; zh: string[] };
  typeValues: { en: string[]; zh: string[] };
  selectValues: { en: string[]; zh: string[] };
}

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function loadLexicon(): SynthLexicon {
  const raw = readFileSync(join(fixturesDir, "lexicon.json"), "utf8");
  return JSON.parse(raw) as SynthLexicon;
}
