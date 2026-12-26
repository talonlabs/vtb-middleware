import type { Locale } from "@talonlabs/protocol";

export type DetectedLanguage = "en" | "zh";

export interface LanguageDetection {
  locale: Locale;
  detectedLanguages: DetectedLanguage[];
  codeSwitching: boolean;
}

const CJK_PATTERN = /[\u3400-\u9FFF\uF900-\uFAFF]/;
const LATIN_PATTERN = /[A-Za-z]/;

export function detectLanguage(text: string): LanguageDetection {
  const hasChinese = CJK_PATTERN.test(text);
  const hasEnglish = LATIN_PATTERN.test(text);

  if (hasChinese && hasEnglish) {
    return {
      locale: "mixed",
      detectedLanguages: ["zh", "en"],
      codeSwitching: true,
    };
  }

  if (hasChinese) {
    return {
      locale: "zh",
      detectedLanguages: ["zh"],
      codeSwitching: false,
    };
  }

  return {
    locale: "en",
    detectedLanguages: ["en"],
    codeSwitching: false,
  };
}

export function normalizeTranscript(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export function completeLanguageDetection(
  transcript: string,
  override?: Partial<LanguageDetection>,
): LanguageDetection {
  const detected = detectLanguage(transcript);
  const locale = override?.locale ?? detected.locale;
  const detectedLanguages =
    override?.detectedLanguages ??
    (locale === "mixed" ? (["zh", "en"] as DetectedLanguage[]) : locale === "zh" ? (["zh"] as DetectedLanguage[]) : (["en"] as DetectedLanguage[]));
  const codeSwitching = override?.codeSwitching ?? locale === "mixed";

  if (locale === "mixed") {
    return {
      locale,
      detectedLanguages: uniqueLanguages(["zh", "en", ...detectedLanguages]),
      codeSwitching: true,
    };
  }

  if (locale === "zh" && !detectedLanguages.includes("zh")) {
    return { locale, detectedLanguages: ["zh", ...detectedLanguages], codeSwitching };
  }

  if (locale === "en" && !detectedLanguages.includes("en")) {
    return { locale, detectedLanguages: ["en", ...detectedLanguages], codeSwitching };
  }

  return { locale, detectedLanguages, codeSwitching };
}

function uniqueLanguages(values: DetectedLanguage[]): DetectedLanguage[] {
  const seen = new Set<DetectedLanguage>();
  const result: DetectedLanguage[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}
