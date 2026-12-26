import { SCHEMA_VERSION, type VoiceInput } from "@talonlabs/protocol";
import {
  MockAsrProvider,
  completeLanguageDetection,
  normalizeTranscript,
} from "@talonlabs/voice-io";

export const E2E_RUNTIME_TIMESTAMP = "2026-12-25T00:00:00.000Z";

export async function transcribeUtterance(input: {
  sessionId: string;
  utteranceId: string;
  sequence: number;
  transcript: string;
}): Promise<VoiceInput> {
  const asr = new MockAsrProvider({ id: "e2e-runtime-asr" });
  const finals: string[] = [];
  asr.onFinal((event) => {
    finals.push(event.transcript);
  });
  await asr.startSession({ sessionId: input.sessionId });
  asr.emitFinal({
    transcript: input.transcript,
    timestamp: E2E_RUNTIME_TIMESTAMP,
  });
  await asr.close();

  const raw = finals[0] ?? input.transcript;
  const normalized = normalizeTranscript(raw);
  const language = completeLanguageDetection(raw);

  return {
    schemaVersion: SCHEMA_VERSION,
    sessionId: input.sessionId,
    utteranceId: input.utteranceId,
    sequence: input.sequence,
    kind: "final",
    transcript: { raw, normalized },
    locale: language.locale,
    language: {
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      rawText: raw,
      normalizedText: normalized,
    },
    bargeIn: { active: false },
    timestamp: E2E_RUNTIME_TIMESTAMP,
  };
}
