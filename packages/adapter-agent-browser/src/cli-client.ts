import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AdapterError } from "@talonlabs/adapter-spi";
import type {
  AgentBrowserClient,
  AgentBrowserCommandResult,
  AgentBrowserRunOptions,
} from "./client.js";

export interface CliAgentBrowserClientOptions {
  binary?: string;
  session: string;
  endpoint?: string;
  headed?: boolean;
  timeoutMs?: number;
}

export class CliAgentBrowserClient implements AgentBrowserClient {
  private readonly binary: string;
  private readonly session: string;
  private readonly endpoint: string | undefined;
  private readonly headed: boolean;
  private readonly timeoutMs: number;

  constructor(options: CliAgentBrowserClientOptions) {
    this.binary = options.binary ?? "agent-browser";
    this.session = options.session;
    this.endpoint = options.endpoint;
    this.headed = options.headed ?? false;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  async run(args: string[], options: AgentBrowserRunOptions = {}): Promise<AgentBrowserCommandResult> {
    if (args[0] === "screenshot") {
      return this.screenshot(options);
    }
    return this.invoke(args, options);
  }

  async close(): Promise<void> {
    await this.invoke(["close"], {});
  }

  buildArgv(args: string[]): string[] {
    const argv = ["--session", this.session, "--json"];
    if (this.endpoint) {
      argv.push("--cdp", this.endpoint);
    }
    if (this.headed) {
      argv.push("--headed");
    }
    argv.push(...args);
    return argv;
  }

  private async screenshot(options: AgentBrowserRunOptions): Promise<AgentBrowserCommandResult> {
    const directory = await mkdtemp(join(tmpdir(), "vtb-agent-browser-"));
    const path = join(directory, "screenshot.png");
    try {
      const result = await this.invoke(["screenshot", path], options);
      if (!result.success) {
        return result;
      }
      const data = asRecord(result.data);
      if (typeof data.base64 === "string" && data.base64.length > 0) {
        return result;
      }
      const bytes = await readFile(path);
      return {
        success: true,
        data: {
          mimeType: "image/png",
          base64: bytes.toString("base64"),
          width: typeof data.width === "number" ? data.width : 1,
          height: typeof data.height === "number" ? data.height : 1,
        },
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async invoke(
    args: string[],
    options: AgentBrowserRunOptions,
  ): Promise<AgentBrowserCommandResult> {
    if (options.signal?.aborted) {
      throw new AdapterError("ABORTED", "Action aborted by voice barge-in.");
    }

    const argv = this.buildArgv(args);
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;

    return await new Promise<AgentBrowserCommandResult>((resolve, reject) => {
      const child = spawn(this.binary, argv, {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new AdapterError("TIMEOUT", `agent-browser timed out after ${timeoutMs}ms.`, true));
      }, timeoutMs);

      const onAbort = () => {
        child.kill("SIGTERM");
        reject(new AdapterError("ABORTED", "Action aborted by voice barge-in."));
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        if (options.signal?.aborted) {
          reject(new AdapterError("ABORTED", "Action aborted by voice barge-in."));
          return;
        }
        const parsed = parseCliJson(stdout);
        if (parsed) {
          resolve(parsed);
          return;
        }
        if (code === 0) {
          resolve({ success: true, data: { stdout } });
          return;
        }
        resolve({
          success: false,
          error: stderr.trim() || stdout.trim() || `agent-browser exited with code ${code ?? "unknown"}`,
          code: "unknown",
        });
      });
    });
  }
}

function parseCliJson(stdout: string): AgentBrowserCommandResult | null {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      const last = parsed.at(-1);
      return normalizeResult(last);
    }
    return normalizeResult(parsed);
  } catch {
    return null;
  }
}

function normalizeResult(value: unknown): AgentBrowserCommandResult | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.success !== "boolean") {
    return { success: true, data: record };
  }
  return {
    success: record.success,
    data: record.data,
    error: typeof record.error === "string" ? record.error : undefined,
    code: typeof record.code === "string" ? record.code : undefined,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object") {
    return value as Record<string, unknown>;
  }
  return {};
}
