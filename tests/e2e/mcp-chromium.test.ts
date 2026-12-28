import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CdpBrowserAdapter, findChromeExecutable } from "@talonlabs/adapter-cdp";
import { PlaywrightBrowserAdapter } from "@talonlabs/adapter-playwright";
import type { BrowserAdapter } from "@talonlabs/adapter-spi";
import { ImmediateDeclineApprovalProvider } from "../../packages/mcp/src/approval.ts";
import { VtbMcpSession } from "../../packages/mcp/src/session.ts";
import { RecordingApprovalProvider } from "../../packages/mcp/test/helpers.ts";

type LivePreset = "playwright" | "cdp";

interface LiveAvailability {
  playwright: boolean;
  cdp: boolean;
  reason: string;
}

const FIXTURE_HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>MCP Chromium Fixture</title></head>
  <body>
    <h1>MCP Chromium Fixture</h1>
    <button id="continue" type="button" onclick="document.getElementById('status').textContent='continued'">Continue</button>
    <button id="delete" type="button" onclick="document.getElementById('status').textContent='deleted'">Delete</button>
    <a id="cross" href="CROSS_ORIGIN_PLACEHOLDER">Leave site</a>
    <p id="status">idle</p>
  </body>
</html>`;

async function detectPlaywrightChromium(): Promise<boolean> {
  try {
    const playwright = (await import("playwright")) as {
      chromium: { launch: (opts: { headless?: boolean }) => Promise<{ close: () => Promise<void> }> };
    };
    const browser = await playwright.chromium.launch({ headless: true });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

async function detectLiveAvailability(): Promise<LiveAvailability> {
  const playwright = await detectPlaywrightChromium();
  const chromeExecutable = await findChromeExecutable();
  return {
    playwright,
    cdp: chromeExecutable !== null,
    reason: [
      playwright ? "Playwright Chromium launched." : "Playwright Chromium is unavailable.",
      chromeExecutable
        ? `Chrome executable found at ${chromeExecutable}.`
        : "No Chrome or Chromium executable found.",
    ].join(" "),
  };
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Failed to bind fixture server."));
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

const availability = await detectLiveAvailability();

describe("live Chromium MCP availability", () => {
  it("records whether Playwright and CDP Chromium are available", () => {
    expect(typeof availability.playwright).toBe("boolean");
    expect(typeof availability.cdp).toBe("boolean");
    if (!availability.playwright || !availability.cdp) {
      console.warn(`Skipping some live MCP Chromium assertions: ${availability.reason}`);
    }
  });
});

describe.skipIf(!availability.playwright)("MCP Playwright Chromium", () => {
  runMcpSuite("playwright", () => new PlaywrightBrowserAdapter());
});

describe.skipIf(!availability.cdp)("MCP CDP Chromium", () => {
  runMcpSuite("cdp", () => new CdpBrowserAdapter());
});

function runMcpSuite(preset: LivePreset, createAdapter: () => BrowserAdapter): void {
  let fixture: Server;
  let evil: Server;
  let origin = "";
  let evilOrigin = "";

  beforeAll(async () => {
    evil = createServer((_request: IncomingMessage, response: ServerResponse) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Evil</title><p id='secret'>cross-origin secret</p>");
    });
    const evilPort = await listen(evil);
    evilOrigin = `http://127.0.0.1:${evilPort}`;

    fixture = createServer((request, response) => {
      const url = request.url ?? "/";
      if (url.startsWith("/redirect")) {
        response.writeHead(302, { location: `${evilOrigin}/stolen` });
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(FIXTURE_HTML.replace("CROSS_ORIGIN_PLACEHOLDER", `${evilOrigin}/stolen`));
    });
    const port = await listen(fixture);
    origin = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await closeServer(fixture);
    await closeServer(evil);
  });

  async function withSession(
    approval: ImmediateDeclineApprovalProvider | RecordingApprovalProvider,
    run: (session: VtbMcpSession) => Promise<void>,
  ): Promise<void> {
    const session = new VtbMcpSession({
      adapter: createAdapter(),
      allowedOrigins: [origin],
      headless: true,
      approval,
      sessionId: `sess_mcp_${preset}_${Math.random().toString(16).slice(2)}`,
    });
    try {
      const navigated = await session.act({
        requestId: `${preset}-nav`,
        action: { type: "navigate", url: `${origin}/` },
      });
      expect(navigated.status).toBe("executed");
      await run(session);
    } finally {
      await session.close();
    }
  }

  it(`${preset} observes and clicks through the MCP session`, async () => {
    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const observed = await session.observe({ query: "Continue" });
      expect("elements" in observed).toBe(true);
      if ("elements" in observed) {
        expect(observed.elements.some((element) => element.name === "Continue")).toBe(true);
        expect(observed.untrusted).toBe(true);
      }
      const clicked = await session.act({
        requestId: `${preset}-continue`,
        action: { type: "click", target: { name: "Continue" } },
      });
      expect(clicked.status).toBe("executed");
    });
  });

  it(`${preset} requires out-of-band approval for Delete and executes after approval`, async () => {
    const declined = new ImmediateDeclineApprovalProvider();
    await withSession(declined, async (session) => {
      const blocked = await session.act({
        requestId: `${preset}-delete-none`,
        action: { type: "click", target: { name: "Delete" } },
      });
      expect(blocked.status).toBe("rejected");
      expect(blocked.reason).toBe("CONFIRMATION_UNAVAILABLE");
    });

    const approval = new RecordingApprovalProvider();
    await withSession(approval, async (session) => {
      const approved = await session.act({
        requestId: `${preset}-delete-ok`,
        action: { type: "click", target: { name: "Delete" } },
      });
      expect(approval.requests.length).toBe(1);
      expect(approved.status).toBe("executed");
    });
  });

  it(`${preset} blocks disallowed navigation and quarantines cross-origin redirects`, async () => {
    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const blocked = await session.act({
        requestId: `${preset}-file`,
        action: { type: "navigate", url: "file:///etc/passwd" },
      });
      expect(blocked.status).toBe("rejected");

      const redirected = await session.act({
        requestId: `${preset}-redirect`,
        action: { type: "navigate", url: `${origin}/redirect` },
      });
      expect(["rejected", "error"]).toContain(redirected.status);
      expect(JSON.stringify(redirected)).not.toContain("cross-origin secret");

      const observed = await session.observe({});
      expect("status" in observed).toBe(true);
      expect(JSON.stringify(observed)).not.toContain("cross-origin secret");
    });
  });
}
