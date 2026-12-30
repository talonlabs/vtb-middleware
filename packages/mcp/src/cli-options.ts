import type { AdapterName } from "./adapters.js";
import type { AgentMode } from "./policy.js";

export interface CliOptions {
  allowedOrigins: string[];
  adapter: AdapterName | "mock";
  mode: AgentMode;
  headed: boolean;
  approval: "local" | "none";
  demo: boolean;
  doctor: boolean;
  traceFile?: string;
}

export function usage(): string {
  return `talon-mcp --allow-origin <origin> [--allow-origin <origin> ...]
          [--adapter cdp|playwright|agent-browser]
          [--mode guarded|confirm-all|read-only]
          [--headed]
          [--approval local|none]
          [--trace-file <path>]
          [--demo]
          [--doctor]`;
}

export function parseCliOptions(argv: string[]): CliOptions {
  const allowedOrigins: string[] = [];
  let adapter: AdapterName | "mock" = "cdp";
  let mode: AgentMode = "guarded";
  let headed = false;
  let approval: "local" | "none" = "local";
  let approvalSpecified = false;
  let demo = false;
  let doctor = false;
  let traceFile: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      throw new Error(usage());
    }
    if (arg === "--doctor") {
      doctor = true;
      continue;
    }
    if (arg === "--demo") {
      demo = true;
      adapter = "mock";
      continue;
    }
    if (arg === "--allow-origin") {
      const value = argv[++index];
      if (!value) {
        throw new Error("--allow-origin requires a value.");
      }
      allowedOrigins.push(value);
      continue;
    }
    if (arg === "--adapter") {
      const value = argv[++index];
      if (value !== "cdp" && value !== "playwright" && value !== "agent-browser") {
        throw new Error("--adapter must be cdp, playwright, or agent-browser.");
      }
      adapter = value;
      continue;
    }
    if (arg === "--mode") {
      const value = argv[++index];
      if (value !== "guarded" && value !== "confirm-all" && value !== "read-only") {
        throw new Error("--mode must be guarded, confirm-all, or read-only.");
      }
      mode = value;
      continue;
    }
    if (arg === "--headed") {
      headed = true;
      continue;
    }
    if (arg === "--approval") {
      const value = argv[++index];
      if (value !== "local" && value !== "none") {
        throw new Error("--approval must be local or none.");
      }
      approval = value;
      approvalSpecified = true;
      continue;
    }
    if (arg === "--trace-file") {
      const value = argv[++index];
      if (!value) {
        throw new Error("--trace-file requires a value.");
      }
      traceFile = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (doctor) {
    return {
      allowedOrigins,
      adapter,
      mode,
      headed,
      approval,
      demo,
      doctor,
      ...(traceFile ? { traceFile } : {}),
    };
  }

  if (demo && allowedOrigins.length === 0) {
    allowedOrigins.push("https://example.test");
  }

  if (allowedOrigins.length === 0) {
    throw new Error("At least one --allow-origin is required.");
  }

  return {
    allowedOrigins,
    adapter: demo ? "mock" : adapter,
    mode,
    headed,
    approval: demo && !approvalSpecified ? "none" : approval,
    demo,
    doctor,
    ...(traceFile ? { traceFile } : {}),
  };
}
