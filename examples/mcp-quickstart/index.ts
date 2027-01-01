import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { findChromeExecutable } from "@talonlabs/adapter-cdp";

const EXPECTED_TOOLS = ["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"] as const;
const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(EXAMPLE_DIR, "../..");
const FIXTURE_HTML = readFileSync(join(EXAMPLE_DIR, "fixture.html"), "utf8");

export type McpQuickstartMode = "auto" | "demo" | "cdp" | "playwright";

export interface McpQuickstartResult {
  mode: "demo" | "cdp" | "playwright";
  tools: string[];
  navigated: string;
  observed: boolean;
  typed: string;
  clicked: string;
  fixtureStatus: string;
}

interface FixtureServer {
  origin: string;
  url: string;
  close: () => Promise<void>;
}

function structuredStatus(result: { structuredContent?: unknown }): string {
  const payload = result.structuredContent as { status?: string } | undefined;
  return payload?.status ?? "error";
}

function inheritedEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export function parseQuickstartMode(argv: string[]): McpQuickstartMode {
  if (argv.includes("--demo")) {
    return "demo";
  }
  const equals = argv.find((item) => item.startsWith("--adapter="));
  const flagIndex = argv.indexOf("--adapter");
  const value = equals?.slice("--adapter=".length) ?? (flagIndex >= 0 ? argv[flagIndex + 1] : undefined);
  if (!value) {
    return "auto";
  }
  if (value === "auto" || value === "demo" || value === "cdp" || value === "playwright") {
    return value;
  }
  throw new Error(`Unknown adapter: ${value}`);
}

export function resolveTalonMcpCli(): { command: string; args: string[] } {
  const override = process.env.TALON_MCP_CLI?.trim();
  if (override) {
    return { command: process.execPath, args: [override] };
  }
  const distCli = join(REPO_ROOT, "packages/mcp/dist/cli.js");
  if (existsSync(distCli)) {
    return { command: process.execPath, args: [distCli] };
  }
  return { command: "npx", args: ["-y", "-p", "@talonlabs/mcp@0.3.0", "talon-mcp"] };
}

async function playwrightChromiumAvailable(): Promise<boolean> {
  try {
    const playwrightSpecifier = "playwright";
    const playwright = (await import(playwrightSpecifier)) as {
      chromium: { launch: (opts: { headless?: boolean }) => Promise<{ close: () => Promise<void> }> };
    };
    const browser = await playwright.chromium.launch({ headless: true });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

export async function resolveLaunchMode(requested: McpQuickstartMode): Promise<"demo" | "cdp" | "playwright"> {
  if (requested === "demo" || requested === "cdp" || requested === "playwright") {
    return requested;
  }
  if ((await findChromeExecutable()) !== null) {
    return "cdp";
  }
  if (await playwrightChromiumAvailable()) {
    return "playwright";
  }
  return "demo";
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Failed to bind the quickstart fixture server."));
        return;
      }
      resolve(address.port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

export async function startFixtureServer(): Promise<FixtureServer> {
  let status = "idle";
  const server = createServer((request, response) => {
    const url = request.url ?? "/";
    if (url.startsWith("/status")) {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ status }));
      return;
    }
    if (request.method === "POST" && url.startsWith("/continued")) {
      status = "continued";
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(FIXTURE_HTML);
  });
  const port = await listen(server);
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    url: `${origin}/`,
    close: () => closeServer(server),
  };
}

async function readFixtureStatus(url: string): Promise<string> {
  const response = await fetch(url);
  const payload = (await response.json()) as { status?: string };
  return payload.status ?? "unknown";
}

async function waitForFixtureStatus(url: string, expected: string): Promise<string> {
  const deadline = Date.now() + 5_000;
  let status = await readFixtureStatus(url);
  while (status !== expected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    status = await readFixtureStatus(url);
  }
  return status;
}

export async function runMcpQuickstart(
  requested: McpQuickstartMode = "auto",
): Promise<McpQuickstartResult> {
  const mode = await resolveLaunchMode(requested);
  const fixture = mode === "demo" ? null : await startFixtureServer();
  const cli = resolveTalonMcpCli();
  const cliArgs =
    mode === "demo"
      ? ["--demo"]
      : ["--adapter", mode, "--allow-origin", fixture!.origin, "--approval", "none"];

  const transport = new StdioClientTransport({
    command: cli.command,
    args: [...cli.args, ...cliArgs],
    stderr: "pipe",
    env: inheritedEnv(),
  });
  const client = new Client({ name: "vtb-mcp-quickstart", version: "0.0.0" });

  try {
    await client.connect(transport);
    const listed = await client.listTools();
    const tools = listed.tools.map((tool) => tool.name).sort();

    let navigated = "skipped";
    if (fixture) {
      navigated = structuredStatus(
        await client.callTool({
          name: "vtb_act",
          arguments: {
            requestId: "quickstart-nav-1",
            action: { type: "navigate", url: fixture.url },
          },
        }),
      );
    }

    const observed = await client.callTool({
      name: "vtb_observe",
      arguments: { query: "Continue", viewport: true },
    });
    const observation = observed.structuredContent as { elements?: Array<{ name: string }> } | undefined;
    const typed = structuredStatus(
      await client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "quickstart-type-1",
          action: { type: "type", target: { name: "Email", role: "textbox" }, text: "agent@example.test" },
        },
      }),
    );
    const clicked = structuredStatus(
      await client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "quickstart-click-1",
          action: { type: "click", target: { name: "Continue", role: "button" } },
        },
      }),
    );

    let fixtureStatus = "demo";
    if (fixture) {
      fixtureStatus = await waitForFixtureStatus(`${fixture.origin}/status`, "continued");
    }

    return {
      mode,
      tools,
      navigated,
      observed: Boolean(observation?.elements?.some((element) => element.name === "Continue")),
      typed,
      clicked,
      fixtureStatus,
    };
  } finally {
    await client.close();
    await fixture?.close();
  }
}

async function main(): Promise<void> {
  const result = await runMcpQuickstart(parseQuickstartMode(process.argv.slice(2)));
  if (JSON.stringify(result.tools) !== JSON.stringify([...EXPECTED_TOOLS])) {
    throw new Error(`Unexpected tools: ${result.tools.join(", ")}`);
  }
  if (!result.observed || result.typed !== "executed" || result.clicked !== "executed") {
    throw new Error(`Quickstart did not complete: ${JSON.stringify(result)}`);
  }
  if (result.mode !== "demo" && (result.navigated !== "executed" || result.fixtureStatus !== "continued")) {
    throw new Error(`Real-browser quickstart did not update the fixture: ${JSON.stringify(result)}`);
  }
  console.log(JSON.stringify(result, null, 2));
}

const isDirectRun = process.argv[1]?.includes("examples/mcp-quickstart");
if (isDirectRun) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "MCP quickstart failed.";
    console.error(message);
    process.exit(1);
  });
}
