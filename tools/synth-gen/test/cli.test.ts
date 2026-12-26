import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateColdStartDataset, serializeDatasetJsonl } from "../src/index.ts";
import { runSynthGenCli } from "../src/cli.ts";

describe("synth-gen CLI", () => {
  it("writes a deterministic JSONL dataset for a seed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vtb-synth-cli-"));
    const outPath = join(dir, "cold-start.jsonl");

    const exitCode = await runSynthGenCli(["--seed", "11", "--count", "600", "--out", outPath]);
    expect(exitCode).toBe(0);

    const written = readFileSync(outPath, "utf8");
    const expected = serializeDatasetJsonl(generateColdStartDataset({ seed: 11, count: 600 }));
    expect(written).toBe(expected);

    const lines = written.trim().split("\n");
    expect(lines.length).toBe(600);
    const first = JSON.parse(lines[0] ?? "{}") as { id?: string; voice?: { schemaVersion?: string } };
    expect(first.id).toBeTruthy();
    expect(first.voice?.schemaVersion).toBe("1.0.0");
  });
});
