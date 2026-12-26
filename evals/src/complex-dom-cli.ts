import { pathToFileURL } from "node:url";
import { runComplexDomEval } from "./complex-dom.js";
import { formatComplexDomReportJson, formatComplexDomReportMarkdown } from "./format.js";
import { evaluateComplexDomGates } from "./gates.js";
import type { ComplexDomEvalOptions, ComplexDomEvalReport } from "./report.js";

export interface ComplexDomCliArgs {
  seed: number;
  samples: number;
  format: "markdown" | "json";
  checkGates: boolean;
}

export interface ComplexDomCliIo {
  stdout: { write(chunk: string): boolean };
  stderr: { write(chunk: string): boolean };
  runComplexDomEval?: (options: ComplexDomEvalOptions) => Promise<ComplexDomEvalReport>;
}

export function parseComplexDomCliArgs(argv: readonly string[]): ComplexDomCliArgs {
  let seed = 42;
  let samples = 600;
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

export async function runComplexDomCli(
  argv: readonly string[],
  io: ComplexDomCliIo = defaultIo(),
): Promise<number> {
  const args = parseComplexDomCliArgs(argv);
  const evaluate = io.runComplexDomEval ?? runComplexDomEval;
  const report = await evaluate({ seed: args.seed, samples: args.samples });
  const rendered =
    args.format === "json" ? formatComplexDomReportJson(report) : formatComplexDomReportMarkdown(report);
  io.stdout.write(rendered);

  if (!args.checkGates) {
    return 0;
  }

  const gates = evaluateComplexDomGates(report);
  if (gates.passed) {
    return 0;
  }

  for (const failure of gates.failures) {
    io.stderr.write(`${failure}\n`);
  }
  return 1;
}

function defaultIo(): ComplexDomCliIo {
  return {
    stdout: process.stdout,
    stderr: process.stderr,
  };
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  runComplexDomCli(process.argv.slice(2))
    .then((code) => {
      process.exit(code);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${message}\n`);
      process.exit(1);
    });
}
