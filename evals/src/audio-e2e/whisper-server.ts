import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), "../../scripts/local-whisper-server.py");

export interface WhisperServerHandle {
  baseUrl: string;
  model: string;
  computeType: string;
  stop(): Promise<void>;
}

export interface StartWhisperServerOptions {
  host?: string;
  port?: number;
  model?: string;
  computeType?: string;
  baseUrl?: string;
  /** Reuse an already-running server instead of spawning. */
  external?: boolean;
}

async function waitForHealth(baseUrl: string, timeoutMs = 180_000): Promise<void> {
  const started = Date.now();
  let lastError = "";
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Local Whisper server did not become healthy at ${baseUrl}: ${lastError}`);
}

export async function startWhisperServer(
  options: StartWhisperServerOptions = {},
): Promise<WhisperServerHandle> {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? Number(process.env.VTB_WHISPER_PORT ?? 8090);
  const model = options.model ?? process.env.VTB_WHISPER_MODEL ?? "base";
  const computeType = options.computeType ?? process.env.VTB_WHISPER_COMPUTE ?? "int8";
  const baseUrl = options.baseUrl ?? `http://${host}:${port}`;

  if (options.external || process.env.VTB_WHISPER_EXTERNAL === "1") {
    await waitForHealth(baseUrl);
    return {
      baseUrl,
      model,
      computeType,
      async stop() {
        // External servers are owned by the caller.
      },
    };
  }

  // Reuse only when an existing server reports the same model/compute.
  try {
    const response = await fetch(`${baseUrl}/health`);
    if (response.ok) {
      const health = (await response.json()) as { model?: string; compute_type?: string };
      if (health.model === model && (health.compute_type ?? computeType) === computeType) {
        return {
          baseUrl,
          model,
          computeType,
          async stop() {
            // Leave a pre-existing matching server running.
          },
        };
      }
      // Wrong model already bound on the requested port — pick a free alternate.
      for (let offset = 1; offset <= 8; offset += 1) {
        const candidatePort = port + offset;
        const candidateUrl = `http://${host}:${candidatePort}`;
        try {
          const candidate = await fetch(`${candidateUrl}/health`);
          if (candidate.ok) {
            const candidateHealth = (await candidate.json()) as {
              model?: string;
              compute_type?: string;
            };
            if (
              candidateHealth.model === model &&
              (candidateHealth.compute_type ?? computeType) === computeType
            ) {
              return {
                baseUrl: candidateUrl,
                model,
                computeType,
                async stop() {
                  // Leave a pre-existing matching server running.
                },
              };
            }
            continue;
          }
        } catch {
          // Port appears free; spawn there.
          return spawnWhisperServer({
            host,
            port: candidatePort,
            model,
            computeType,
            baseUrl: candidateUrl,
          });
        }
      }
      throw new Error(
        `Whisper port ${port} is occupied by model=${health.model ?? "unknown"}; no free alternate port found`,
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("occupied by model=")) {
      throw error;
    }
    // Spawn on the requested port below.
  }

  return spawnWhisperServer({ host, port, model, computeType, baseUrl });
}

async function spawnWhisperServer(input: {
  host: string;
  port: number;
  model: string;
  computeType: string;
  baseUrl: string;
}): Promise<WhisperServerHandle> {
  const child: ChildProcessWithoutNullStreams = spawn(
    "python3",
    [
      SCRIPT_PATH,
      "--host",
      input.host,
      "--port",
      String(input.port),
      "--model",
      input.model,
      "--compute-type",
      input.computeType,
    ],
    {
      env: {
        ...process.env,
        PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}`,
        VTB_WHISPER_MODEL: input.model,
        VTB_WHISPER_COMPUTE: input.computeType,
      },
    },
  );

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  child.stdout.on("data", (chunk: Buffer) => {
    process.stdout.write(chunk);
  });

  try {
    await waitForHealth(input.baseUrl);
  } catch (error) {
    child.kill("SIGTERM");
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n${stderr.slice(-1000)}`,
    );
  }

  return {
    baseUrl: input.baseUrl,
    model: input.model,
    computeType: input.computeType,
    async stop() {
      if (child.killed) {
        return;
      }
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          resolve();
        }, 5_000);
        child.on("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
  };
}
