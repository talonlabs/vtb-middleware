import { pathToFileURL } from "node:url";
import { runE2eRuntimeEval } from "./e2e-runtime.js";
import { formatE2eRuntimeReportJson, formatE2eRuntimeReportMarkdown } from "./format.js";
import { evaluateE2eRuntimeGates } from "./gates.js";
import { buildE2eRuntimeJourneys } from "./e2e-runtime-journeys.js";
import type { E2eRuntimeEvalOptions, E2eRuntimeEvalReport } from "./e2e-runtime-report.js";

export interface E2eRuntimeCliArgs {
  seed: number;
  samples: number;
  format: "markdown" | "json";
  checkGates: boolean;
}

export interface E2eRuntimeCliIo {
  stdout: { write(chunk: string): boolean };
  stderr: { write(chunk: string): boolean };
  runE2eRuntimeEval?: (options: E2eRuntimeEvalOptions) => Promise<E2eRuntimeEvalReport>;
}

const DEFAULT_SAMPLES = buildE2eRuntimeJourneys(42).length;

export function parseE2eRuntimeCliArgs(argv: readonly string[]): E2eRuntimeCliArgs {
  let seed = 42;
  let samples = DEFAULT_SAMPLES;
  let format: "markdown" | "json" = "markdown";
  let checkGates = false;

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
  }

  if (!Number.isInteger(seed)) {
    throw new Error("--seed must be an integer");
  }
  if (!Number.isInteger(samples) || samples < 1) {
    throw new Error("--samples must be a positive integer");
  }

  return { seed, samples, format, checkGates };
}

export async function runE2eRuntimeCli(
  argv: readonly string[],
  io: E2eRuntimeCliIo = defaultIo(),
): Promise<number> {
  const args = parseE2eRuntimeCliArgs(argv);
  const evaluate = io.runE2eRuntimeEval ?? runE2eRuntimeEval;
  const report = await evaluate({ seed: args.seed, samples: args.samples });
  const rendered =
    args.format === "json" ? formatE2eRuntimeReportJson(report) : formatE2eRuntimeReportMarkdown(report);
  io.stdout.write(rendered);

  if (!args.checkGates) {
    return 0;
  }

  const gates = evaluateE2eRuntimeGates(report);
  if (gates.passed) {
    return 0;
  }

  for (const failure of gates.failures) {
    io.stderr.write(`${failure}\n`);
  }
  return 1;
}

function defaultIo(): E2eRuntimeCliIo {
  return {
    stdout: process.stdout,
    stderr: process.stderr,
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runE2eRuntimeCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
