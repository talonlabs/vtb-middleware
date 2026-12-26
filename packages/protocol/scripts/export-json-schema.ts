import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exportJsonSchemas } from "../src/json-schema.ts";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "schemas");
mkdirSync(outDir, { recursive: true });

const documents = exportJsonSchemas();
for (const [name, document] of Object.entries(documents)) {
  writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(document, null, 2)}\n`);
}

console.log(`Wrote ${Object.keys(documents).length} JSON Schema documents to ${outDir}`);
