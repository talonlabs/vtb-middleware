import { pathToFileURL } from "node:url";
import { runAsrStressEval } from "./asr-stress.js";
import { formatAsrStressReportJson, formatAsrStressReportMarkdown } from "./format.js";
import { evaluateAsrStressGates, evaluateAsrStressSafetyGates } from "./gates.js";
import type { AsrStressEvalOptions, AsrStressEvalReport } from "./report.js";

export interface AsrStressCliArgs {
  seed: number;
  samples: number;
  format: "markdown" | "json";
  checkGates: boolean;
  safetyOnly: boolean;
}

export interface AsrStressCliIo {
  stdout: { write(chunk: string): boolean };
  stderr: { write(chunk: string): boolean };
  runAsrStressEval?: (options: AsrStressEvalOptions) => Promise<AsrStressEvalReport>;
}

export function parseAsrStressCliArgs(argv: readonly string[]): AsrStressCliArgs {
  let seed = 42;
  let samples = 1000;
  let format: "markdown" | "json" = "markdown";
  let checkGates = false;
  let safetyOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--seed" && value !== undefined) {
      seed = Number(value);
      i += 1;
      continue;
    }
    if (flag === "--samples" && value !== undefined) {
      samples = Number(value);
      i += 1;
      continue;
    }
    if (flag === "--format" && value !== undefined) {
      if (value !== "markdown" && value !== "json") {
        throw new Error("--format must be markdown or json");
      }
      format = value;
      i += 1;
      continue;
    }
    if (flag === "--check-gates") {
      checkGates = true;
    }
    if (flag === "--safety-only") {
      safetyOnly = true;
    }
  }

  if (!Number.isInteger(seed)) {
    throw new Error("--seed must be an integer");
  }
  if (!Number.isInteger(samples) || samples < 1) {
    throw new Error("--samples must be a positive integer");
  }

  return { seed, samples, format, checkGates, safetyOnly };
}

export async function runAsrStressCli(
  argv: readonly string[],
  io: AsrStressCliIo = defaultIo(),
): Promise<number> {
  const args = parseAsrStressCliArgs(argv);
  const evaluate = io.runAsrStressEval ?? runAsrStressEval;
  const report = await evaluate({ seed: args.seed, samples: args.samples });
  const rendered =
    args.format === "json" ? formatAsrStressReportJson(report) : formatAsrStressReportMarkdown(report);
  io.stdout.write(rendered);

  if (!args.checkGates && !args.safetyOnly) {
    return 0;
  }

  const gates = args.safetyOnly ? evaluateAsrStressSafetyGates(report) : evaluateAsrStressGates(report);
  if (gates.passed) {
    return 0;
  }

  for (const failure of gates.failures) {
    io.stderr.write(`${failure}\n`);
  }
  return 1;
}

function defaultIo(): AsrStressCliIo {
  return {
    stdout: process.stdout,
    stderr: process.stderr,
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runAsrStressCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
