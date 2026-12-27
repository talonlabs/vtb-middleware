import { z } from "zod";
import {
  ActionResultSchema,
  ConfidenceEnvelopeSchema,
  DOMSnapshotSchema,
  IntentIRSchema,
  InteractiveElementSchema,
  MatchCandidateSchema,
  TelemetryEventSchema,
  VoiceInputSchema,
} from "./schemas.js";
import { SCHEMA_VERSION } from "./version.js";

export const JSON_SCHEMA_EXPORTS = {
  VoiceInput: VoiceInputSchema,
  IntentIR: IntentIRSchema,
  InteractiveElement: InteractiveElementSchema,
  DOMSnapshot: DOMSnapshotSchema,
  MatchCandidate: MatchCandidateSchema,
  ConfidenceEnvelope: ConfidenceEnvelopeSchema,
  ActionResult: ActionResultSchema,
  TelemetryEvent: TelemetryEventSchema,
} as const;

export function exportJsonSchemas(): Record<string, unknown> {
  const documents: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(JSON_SCHEMA_EXPORTS)) {
    const { $schema, ...definition } = z.toJSONSchema(schema, {
      target: "draft-7",
      reused: "inline",
    });
    documents[name] = {
      $id: `https://voice-to-browser.local/schemas/${SCHEMA_VERSION}/${name}.json`,
      title: name,
      schemaVersion: SCHEMA_VERSION,
      $ref: `#/definitions/${name}`,
      definitions: { [name]: definition },
      $schema,
    };
  }
  return documents;
}
