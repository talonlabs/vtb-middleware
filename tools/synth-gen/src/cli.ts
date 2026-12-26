import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { generateColdStartDataset } from "./generator.js";
import { serializeDatasetJsonl } from "./summary.js";
import { DEFAULT_SAMPLE_COUNT } from "./generator.js";

export interface CliArgs {
  seed: number;
  count: number;
  out: string | null;
}

export function parseCliArgs(argv: readonly string[]): CliArgs {
  let seed = 1;
  let count = DEFAULT_SAMPLE_COUNT;
  let out: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--seed" && value !== undefined) {
      seed = Number(value);
      i += 1;
      continue;
    }
    if (flag === "--count" && value !== undefined) {
      count = Number(value);
      i += 1;
      continue;
    }
    if (flag === "--out" && value !== undefined) {
      out = value;
      i += 1;
    }
  }

  if (!Number.isInteger(seed)) {
    throw new Error("--seed must be an integer");
  }
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("--count must be a positive integer");
  }
  return { seed, count, out };
}

export async function runSynthGenCli(argv: readonly string[]): Promise<number> {
  const args = parseCliArgs(argv);
  const dataset = generateColdStartDataset({ seed: args.seed, count: args.count });
  const jsonl = serializeDatasetJsonl(dataset);
  if (args.out) {
    writeFileSync(args.out, jsonl, "utf8");
  } else {
    process.stdout.write(jsonl);
  }
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runSynthGenCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
