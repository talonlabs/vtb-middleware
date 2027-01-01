import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface OwnedChromiumProcess {
  wsEndpoint: string;
  pid: number;
  close(): Promise<void>;
}

export async function launchOwnedChromium(options: {
  executablePath: string;
  headless?: boolean;
}): Promise<OwnedChromiumProcess> {
  const userDataDir = mkdtempSync(join(tmpdir(), "vtb-playwright-"));
  const args = [
    `--user-data-dir=${userDataDir}`,
    "--remote-debugging-port=0",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "about:blank",
  ];
  if (options.headless !== false) {
    args.unshift("--headless=new");
  }

  const child = spawn(options.executablePath, args, {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const wsEndpoint = await readDevToolsEndpoint(child);
    return {
      wsEndpoint,
      pid: child.pid ?? 0,
      async close() {
        await terminateChild(child);
        await removeProfile(userDataDir);
      },
    };
  } catch (error) {
    await terminateChild(child);
    await removeProfile(userDataDir);
    throw error;
  }
}

async function readDevToolsEndpoint(child: ChildProcess): Promise<string> {
  return await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for the owned Chromium DevTools endpoint."));
    }, 10_000);

    const onData = (chunk: Buffer | string) => {
      output += String(chunk);
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match?.[1]) {
        cleanup();
        resolve(match[1]);
      }
    };
    const onExit = (code: number | null) => {
      cleanup();
      reject(new Error(`Owned Chromium exited before publishing a DevTools endpoint (${code ?? "unknown"}).`));
    };
    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stderr?.off("data", onData);
      child.stdout?.off("data", onData);
      child.off("exit", onExit);
      child.off("error", onError);
    };

    child.stderr?.on("data", onData);
    child.stdout?.on("data", onData);
    child.on("exit", onExit);
    child.on("error", onError);
  });
}

async function terminateChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) {
    return;
  }
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
  });
  killOwnedProcess(child, "SIGTERM");
  const timedOut = await Promise.race([
    exited.then(() => false),
    new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(true), 2_000);
    }),
  ]);
  if (timedOut && child.exitCode === null) {
    killOwnedProcess(child, "SIGKILL");
    await Promise.race([
      exited,
      new Promise<void>((resolve) => {
        setTimeout(resolve, 2_000);
      }),
    ]);
  }
}

function killOwnedProcess(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) {
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // The owned Chromium process may already have exited.
    }
  }
}

async function removeProfile(userDataDir: string): Promise<void> {
  await rm(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 });
}
