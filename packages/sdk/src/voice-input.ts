import { SCHEMA_VERSION, parseVoiceInput, type Locale, type VoiceInput } from "@talonlabs/protocol";
import { completeLanguageDetection, detectLanguage, normalizeTranscript } from "@talonlabs/voice-io";

export function buildVoiceInput(options: {
  sessionId: string;
  utteranceId: string;
  sequence: number;
  raw: string;
  localeHint?: Locale;
  bargeIn?: VoiceInput["bargeIn"];
  kind?: VoiceInput["kind"];
}): VoiceInput {
  const raw = options.raw.trim();
  if (raw.length === 0 && options.bargeIn?.active !== true) {
    throw new Error("Utterance text must not be empty.");
  }
  const normalized = normalizeTranscript(raw);
  const detected = detectLanguage(raw);
  const locale = options.localeHint ?? detected.locale;
  const language = completeLanguageDetection(raw, {
    locale,
    detectedLanguages: locale === "mixed" ? ["zh", "en"] : detected.detectedLanguages,
    codeSwitching: locale === "mixed" ? true : detected.codeSwitching,
  });

  return parseVoiceInput({
    schemaVersion: SCHEMA_VERSION,
    sessionId: options.sessionId,
    utteranceId: options.utteranceId,
    sequence: options.sequence,
    kind: options.kind ?? "final",
    transcript: { raw, normalized },
    locale: language.locale,
    language: {
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      rawText: raw,
      normalizedText: normalized,
    },
    bargeIn: options.bargeIn ?? { active: false },
    timestamp: new Date().toISOString(),
  });
}
