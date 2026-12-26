import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { AdapterError } from "@talonlabs/adapter-spi";
import { createDeferred } from "./deferred.js";
import { errorMessage } from "./errors.js";

const POSIX_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

const WINDOWS_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Chromium\\Application\\chrome.exe",
];

const PATH_BINARY_NAMES = [
  "google-chrome",
  "google-chrome-stable",
  "chromium",
  "chromium-browser",
  "chrome",
];

async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function findChromeExecutable(): Promise<string | null> {
  const explicit = [
    process.env.VTB_CHROME_PATH,
    process.env.CHROME_PATH,
    process.env.CHROMIUM_PATH,
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
  for (const candidate of explicit) {
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }
  const platformCandidates =
    process.platform === "win32" ? WINDOWS_CANDIDATES : POSIX_CANDIDATES;
  for (const candidate of platformCandidates) {
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }
  const pathDirectories = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const directory of pathDirectories) {
    for (const name of PATH_BINARY_NAMES) {
      const candidate = join(directory, name);
      if (await isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export interface LocalChromeLaunchOptions {
  executable?: string;
  headless?: boolean;
  timeoutMs?: number;
  lowPriority?: boolean;
}

export interface LocalChromeLaunch {
  endpoint: string;
  executable: string;
  close: () => Promise<void>;
}

interface DevToolsEndpointWaiter {
  promise: Promise<string>;
  cancel: () => void;
}

function waitForDevToolsEndpoint(
  child: ChildProcess,
  timeoutMs: number,
): DevToolsEndpointWaiter {
  const { promise, resolve, reject } = createDeferred<string>();
  let settled = false;
  let stderrBuffer = "";
  const timer = setTimeout(() => {
    finish();
    reject(new AdapterError("TIMEOUT", "Timed out waiting for Chrome DevTools endpoint.", true));
  }, timeoutMs);
  const onData = (chunk: Buffer | string) => {
    stderrBuffer += chunk.toString();
    const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderrBuffer);
    if (match?.[1]) {
      finish();
      resolve(match[1].trim());
    }
  };
  const onError = (error: Error) => {
    finish();
    reject(
      new AdapterError(
        "NOT_CONNECTED",
        `Unable to launch Chrome: ${error.message}`,
      ),
    );
  };
  const onExit = (code: number | null) => {
    finish();
    reject(
      new AdapterError(
        "NOT_CONNECTED",
        `Chrome exited before exposing DevTools (code ${String(code)}): ${stderrBuffer.trim()}`,
      ),
    );
  };
  const finish = () => {
    if (settled) {
      return;
    }
    settled = true;
    clearTimeout(timer);
    child.stderr?.off("data", onData);
    child.off("error", onError);
    child.off("exit", onExit);
  };
  child.stderr?.on("data", onData);
  child.on("error", onError);
  child.on("exit", onExit);
  return {
    promise,
    cancel: finish,
  };
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const exited = createDeferred<void>();
  child.once("exit", () => exited.resolve());
  try {
    child.kill("SIGTERM");
  } catch {
    return;
  }
  const killTimer = setTimeout(() => {
    try {
      child.kill("SIGKILL");
    } catch {
      // The process may have exited between the timeout and kill.
    }
  }, 2_000);
  const graceTimer = setTimeout(() => {
    exited.resolve();
  }, 2_500);
  await exited.promise;
  clearTimeout(killTimer);
  clearTimeout(graceTimer);
}

export async function launchLocalChrome(
  options: LocalChromeLaunchOptions = {},
): Promise<LocalChromeLaunch> {
  const executable = options.executable ?? (await findChromeExecutable());
  if (!executable) {
    throw new AdapterError(
      "NOT_CONNECTED",
      "No local Chrome or Chromium executable found. Set VTB_CHROME_PATH or pass an endpoint.",
    );
  }
  const profile = await mkdtemp(join(tmpdir(), "vtb-cdp-"));
  const lowPriority = options.lowPriority === true && process.platform !== "win32";
  const args = [
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-extensions",
    "--disable-gpu",
    "--window-size=1280,720",
    "--no-sandbox",
    ...(options.headless === false ? [] : ["--headless=new"]),
    "about:blank",
  ];
  const child = lowPriority
    ? spawn("nice", ["-n", "19", executable, ...args], { stdio: ["ignore", "ignore", "pipe"] })
    : spawn(executable, args, { stdio: ["ignore", "ignore", "pipe"] });
  const waiter = waitForDevToolsEndpoint(child, options.timeoutMs ?? 10_000);
  let endpoint: string;
  try {
    endpoint = await waiter.promise;
  } catch (error) {
    waiter.cancel();
    await stopChild(child);
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
    if (error instanceof AdapterError) {
      throw error;
    }
    throw new AdapterError(
      "NOT_CONNECTED",
      `Unable to launch Chrome: ${errorMessage(error)}`,
    );
  }
  return {
    endpoint,
    executable,
    close: async () => {
      await stopChild(child);
      await rm(profile, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

export interface CdpChromiumAvailability {
  available: boolean;
  executable: string | null;
  reason: string;
}

export async function detectLocalChrome(timeoutMs = 8_000): Promise<CdpChromiumAvailability> {
  const executable = await findChromeExecutable();
  if (!executable) {
    return {
      available: false,
      executable: null,
      reason: "No Chrome or Chromium executable found.",
    };
  }
  try {
    const launched = await launchLocalChrome({ headless: true, timeoutMs, executable });
    await launched.close();
    return {
      available: true,
      executable,
      reason: "Chrome launched with remote debugging.",
    };
  } catch (error) {
    return {
      available: false,
      executable,
      reason: errorMessage(error),
    };
  }
}
