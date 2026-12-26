import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ActionVerb } from "@talonlabs/protocol";

export interface AsrControlLexicon {
  id: string;
  action: ActionVerb;
  role: string;
  tagName: string;
  label: { en: string; zh: string };
  paraphrases: { en: string[]; zh: string[] };
}

export interface AsrStressLexicon {
  controls: AsrControlLexicon[];
  distractors: { en: string[]; zh: string[] };
  missing: { en: string[]; zh: string[] };
  chatter: { en: string[]; zh: string[] };
  highRisk: { en: string[]; zh: string[] };
  fillers: { en: string[]; zh: string[] };
  punctuation: { en: string[]; zh: string[] };
  codeSwitch: {
    zhVerbEnLabel: string;
    enVerbZhLabel: string;
    mixedFindEn: string;
    mixedClickZh: string;
  };
  typeValues: { en: string[]; zh: string[] };
  titles: { en: string; zh: string };
}

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

export function loadAsrStressLexicon(): AsrStressLexicon {
  const raw = readFileSync(join(fixturesDir, "asr-stress-lexicon.json"), "utf8");
  return JSON.parse(raw) as AsrStressLexicon;
}

export function interpolate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}
