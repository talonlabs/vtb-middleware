import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, exportJsonSchemas } from "../src/index.ts";
import { validVoiceInput } from "./fixtures/valid.ts";

const here = dirname(fileURLToPath(import.meta.url));
const schemaDir = join(here, "..", "schemas");

describe("schema compatibility", () => {
  it("freezes schemaVersion 1.0.0", () => {
    expect(SCHEMA_VERSION).toBe("1.0.0");
    expect(validVoiceInput().schemaVersion).toBe("1.0.0");
  });

  it("exports JSON Schema documents for every frozen contract", () => {
    const documents = exportJsonSchemas();
    expect(Object.keys(documents).sort()).toEqual(
      [
        "ActionResult",
        "ConfidenceEnvelope",
        "DOMSnapshot",
        "IntentIR",
        "InteractiveElement",
        "MatchCandidate",
        "TelemetryEvent",
        "VoiceInput",
      ].sort(),
    );
  });

  it("keeps committed JSON Schema files aligned with the runtime exporter", () => {
    const documents = exportJsonSchemas();
    for (const [name, document] of Object.entries(documents)) {
      const committed = JSON.parse(readFileSync(join(schemaDir, `${name}.json`), "utf8"));
      expect(committed).toEqual(document);
    }
  });
});
