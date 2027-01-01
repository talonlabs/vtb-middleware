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
    <a id="blank" href="CROSS_ORIGIN_PLACEHOLDER" target="_blank">Leave blank</a>
    <button id="jsnav" type="button" onclick="window.location='CROSS_ORIGIN_PLACEHOLDER'">Go away</button>
    <form action="CROSS_ORIGIN_PLACEHOLDER" method="get">
      <button id="crossform" type="submit">Post abroad</button>
    </form>
    <a id="hopsame" href="/hop302">Hop same 302</a>
    <a id="hopblank302" href="/hop302" target="_blank">Hop blank 302</a>
    <a id="hopblank307" href="/hop307" target="_blank">Hop blank 307</a>
    <button id="hopopen" type="button" onclick="window.open('/hop307')">Hop open 307</button>
    <form action="/hop302" method="get" target="_blank">
      <button id="hopform" type="submit">Hop form 302</button>
    </form>
    <a id="chainsame" href="/chain1">Chain same</a>
    <a id="chainblank" href="/chain1" target="_blank">Chain blank</a>
    <button id="chainopen" type="button" onclick="window.open('/chain1')">Chain open</button>
    <a id="safechain" href="/safe1">Safe chain</a>
    <a id="chain3same" href="/chain3a">Chain three same</a>
    <a id="chain3blank" href="/chain3a" target="_blank">Chain three blank</a>
    <button id="chain3open" type="button" onclick="window.open('/chain3a')">Chain three open</button>
    <a id="toctoublank" href="/toctou" target="_blank">Toctou blank</a>
    <form method="post" action="/pc307">
      <input type="hidden" name="data" value="payload123" />
      <button id="advance307" type="submit">Follow temporary redirect</button>
    </form>
    <form method="post" action="/post303">
      <input type="hidden" name="data" value="payload123" />
      <button id="advance303" type="submit">Follow see other</button>
    </form>
    <button id="burst" type="button" onclick="for (let i = 0; i < 4; i++) window.open(i % 2 ? '/blocked' : '/allowed', 'p' + i)">Burst popups</button>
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

async function waitForHits(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    request.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", reject);
  });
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
const LIVE_TEST_TIMEOUT_MS = 30_000;
const LIVE_MULTI_SESSION_TIMEOUT_MS = 60_000;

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
  let evilHits = 0;
  let fixtureHits: Array<{ url: string; method: string; body: string }> = [];
  let toctouCount = 0;

  beforeAll(async () => {
    evil = createServer((_request: IncomingMessage, response: ServerResponse) => {
      evilHits += 1;
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Evil</title><p id='secret'>cross-origin secret</p>");
    });
    const evilPort = await listen(evil);
    evilOrigin = `http://127.0.0.1:${evilPort}`;

    fixture = createServer((request, response) => {
      void readBody(request).then((body) => {
        const url = request.url ?? "/";
        fixtureHits.push({ url, method: request.method ?? "GET", body });
        if (url.startsWith("/redirect") || url.startsWith("/hop302")) {
          response.writeHead(302, { location: `${evilOrigin}/stolen` });
          response.end();
          return;
        }
        if (url.startsWith("/hop307")) {
          response.writeHead(307, { location: `${evilOrigin}/stolen` });
          response.end();
          return;
        }
        if (url.startsWith("/chain1")) {
          response.writeHead(302, { location: "/chain2" });
          response.end();
          return;
        }
        if (url.startsWith("/chain2")) {
          response.writeHead(302, { location: `${evilOrigin}/landed-chain` });
          response.end();
          return;
        }
        if (url.startsWith("/chain3a")) {
          response.writeHead(302, { location: "/chain3b" });
          response.end();
          return;
        }
        if (url.startsWith("/chain3b")) {
          response.writeHead(302, { location: "/chain3c" });
          response.end();
          return;
        }
        if (url.startsWith("/chain3c")) {
          response.writeHead(302, { location: `${evilOrigin}/landed-chain3` });
          response.end();
          return;
        }
        if (url.startsWith("/safe1")) {
          response.writeHead(302, { location: "/safe2", "set-cookie": "hop=one; Path=/" });
          response.end();
          return;
        }
        if (url.startsWith("/safe2")) {
          response.writeHead(302, { location: "/safe-landed", "set-cookie": "hop2=two; Path=/" });
          response.end();
          return;
        }
        if (url.startsWith("/safe-landed")) {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end("<!doctype html><title>Safe landed</title><p id='landed'>Safe landed</p>");
          return;
        }
        if (url.startsWith("/loop")) {
          response.writeHead(302, { location: "/loop" });
          response.end();
          return;
        }
        if (url.startsWith("/pc307")) {
          response.writeHead(307, { location: "/pc2-307" });
          response.end();
          return;
        }
        if (url.startsWith("/pc2-307")) {
          response.writeHead(307, { location: "/final" });
          response.end();
          return;
        }
        if (url.startsWith("/final")) {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end("<!doctype html><title>Final</title><p id='final'>Final</p>");
          return;
        }
        if (url.startsWith("/post303")) {
          response.writeHead(303, { location: "/after303" });
          response.end();
          return;
        }
        if (url.startsWith("/after303")) {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end("<!doctype html><title>After 303</title><p id='after'>After 303</p>");
          return;
        }
        if (url.startsWith("/toctou")) {
          toctouCount += 1;
          const location = toctouCount === 1 ? "/safe-landed" : `${evilOrigin}/toctou-landed`;
          response.writeHead(302, { location });
          response.end();
          return;
        }
        if (url.startsWith("/blocked")) {
          response.writeHead(url.includes("303") ? 303 : 302, { location: `${evilOrigin}/x` });
          response.end();
          return;
        }
        if (url.startsWith("/allowed")) {
          response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          response.end("<!doctype html><title>Allowed</title><p>allowed</p>");
          return;
        }
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(FIXTURE_HTML.replaceAll("CROSS_ORIGIN_PLACEHOLDER", `${evilOrigin}/stolen`));
      });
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
  }, LIVE_TEST_TIMEOUT_MS);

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
  }, LIVE_TEST_TIMEOUT_MS);

  it(`${preset} blocks disallowed navigation and quarantines cross-origin redirects`, async () => {
    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const blocked = await session.act({
        requestId: `${preset}-file`,
        action: { type: "navigate", url: "file:///etc/passwd" },
      });
      expect(blocked.status).toBe("rejected");

      const beforeRedirect = evilHits;
      const redirected = await session.act({
        requestId: `${preset}-redirect`,
        action: { type: "navigate", url: `${origin}/redirect` },
      });
      expect(["rejected", "error"]).toContain(redirected.status);
      expect(JSON.stringify(redirected)).not.toContain("cross-origin secret");
      expect(evilHits, "same-tab redirect must not request the disallowed origin").toBe(beforeRedirect);

      const observed = await session.observe({});
      expect("status" in observed).toBe(true);
      expect(JSON.stringify(observed)).not.toContain("cross-origin secret");
    });
  }, LIVE_TEST_TIMEOUT_MS);

  it(`${preset} blocks cross-origin link, popup, script, and form navigations before the disallowed origin is requested`, async () => {
    const cases: Array<{ requestId: string; name: string; approve?: boolean }> = [
      { requestId: `${preset}-cross-link`, name: "Leave site" },
      { requestId: `${preset}-cross-blank`, name: "Leave blank" },
      { requestId: `${preset}-cross-js`, name: "Go away" },
      { requestId: `${preset}-cross-form`, name: "Post abroad", approve: true },
    ];

    for (const item of cases) {
      const approval = item.approve
        ? new RecordingApprovalProvider()
        : new ImmediateDeclineApprovalProvider();
      await withSession(approval, async (session) => {
        const before = evilHits;
        const pending = session.act({
          requestId: item.requestId,
          action: { type: "click", target: { name: item.name } },
        });
        if (item.approve && approval instanceof RecordingApprovalProvider) {
          await Promise.resolve();
          approval.release("approved");
        }
        const clicked = await pending;
        expect(["rejected", "error", "executed"]).toContain(clicked.status);
        expect(JSON.stringify(clicked)).not.toContain("cross-origin secret");
        expect(evilHits, `${item.name} must not request the disallowed origin`).toBe(before);

        const observed = await session.observe({});
        expect(JSON.stringify(observed)).not.toContain("cross-origin secret");
        if ("status" in observed) {
          expect(observed.status).toBe("rejected");
        }
      });
    }
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);

  it(`${preset} blocks allowed-URL 302/307 redirects to a disallowed origin in same-tab and popup navigations`, async () => {
    const cases: Array<{ requestId: string; name: string }> = [
      { requestId: `${preset}-hop-same-302`, name: "Hop same 302" },
      { requestId: `${preset}-hop-blank-302`, name: "Hop blank 302" },
      { requestId: `${preset}-hop-blank-307`, name: "Hop blank 307" },
      { requestId: `${preset}-hop-open-307`, name: "Hop open 307" },
      { requestId: `${preset}-hop-form-302`, name: "Hop form 302" },
    ];

    for (const item of cases) {
      await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
        const before = evilHits;
        const clicked = await session.act({
          requestId: item.requestId,
          action: { type: "click", target: { name: item.name } },
        });
        expect(["rejected", "error", "executed"]).toContain(clicked.status);
        expect(JSON.stringify(clicked)).not.toContain("cross-origin secret");
        expect(evilHits, `${item.name} must not request the disallowed origin`).toBe(before);

        const observed = await session.observe({});
        expect(JSON.stringify(observed)).not.toContain("cross-origin secret");
      });
    }
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);

  it(`${preset} blocks 2-hop allowed redirects that terminate on a disallowed origin`, async () => {
    const clickCases = [
      { requestId: `${preset}-chain-same`, name: "Chain same" },
      { requestId: `${preset}-chain-blank`, name: "Chain blank" },
      { requestId: `${preset}-chain-open`, name: "Chain open" },
    ];
    for (const item of clickCases) {
      await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
        const before = evilHits;
        const clicked = await session.act({
          requestId: item.requestId,
          action: { type: "click", target: { name: item.name } },
        });
        expect(["rejected", "error", "executed"]).toContain(clicked.status);
        expect(evilHits, `${item.name} must not request the disallowed origin`).toBe(before);
        const observed = await session.observe({});
        expect(JSON.stringify(observed)).not.toContain("cross-origin secret");
      });
    }

    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const before = evilHits;
      const navigated = await session.act({
        requestId: `${preset}-chain-direct`,
        action: { type: "navigate", url: `${origin}/chain1` },
      });
      expect(["rejected", "error"]).toContain(navigated.status);
      expect(evilHits, "direct 2-hop navigation must not request the disallowed origin").toBe(before);
    });
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);

  it(`${preset} blocks 3-hop allowed redirects that terminate on a disallowed origin`, async () => {
    const clickCases = [
      { requestId: `${preset}-chain3-same`, name: "Chain three same" },
      { requestId: `${preset}-chain3-blank`, name: "Chain three blank" },
      { requestId: `${preset}-chain3-open`, name: "Chain three open" },
    ];
    for (const item of clickCases) {
      await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
        const before = evilHits;
        const clicked = await session.act({
          requestId: item.requestId,
          action: { type: "click", target: { name: item.name } },
        });
        expect(["rejected", "error", "executed"]).toContain(clicked.status);
        expect(evilHits, `${item.name} must not request the disallowed origin`).toBe(before);
      });
    }

    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const before = evilHits;
      const navigated = await session.act({
        requestId: `${preset}-chain3-direct`,
        action: { type: "navigate", url: `${origin}/chain3a` },
      });
      expect(["rejected", "error"]).toContain(navigated.status);
      expect(evilHits, "direct 3-hop navigation must not request the disallowed origin").toBe(before);
    });
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);

  it(`${preset} submits a 307 POST redirect chain once per hop`, async () => {
    const approval = new RecordingApprovalProvider();
    await withSession(approval, async (session) => {
      fixtureHits = [];
      const pending = session.act({
        requestId: `${preset}-post-307`,
        action: { type: "click", target: { name: "Follow temporary redirect" } },
      });
      await Promise.resolve();
      approval.release("approved");
      const clicked = await pending;
      expect(clicked.status).toBe("executed");
      await waitForHits(() =>
        fixtureHits.filter((hit) => ["/pc307", "/pc2-307", "/final"].some((path) => hit.url.startsWith(path)))
          .length >= 3,
      );
      const hops = fixtureHits.filter((hit) =>
        ["/pc307", "/pc2-307", "/final"].some((path) => hit.url.startsWith(path)),
      );
      expect(hops.filter((hit) => hit.url.startsWith("/pc307"))).toEqual([
        { url: "/pc307", method: "POST", body: "data=payload123" },
      ]);
      expect(hops.filter((hit) => hit.url.startsWith("/pc2-307"))).toEqual([
        { url: "/pc2-307", method: "POST", body: "data=payload123" },
      ]);
      expect(hops.filter((hit) => hit.url.startsWith("/final"))).toEqual([
        { url: "/final", method: "POST", body: "data=payload123" },
      ]);
    });
  }, LIVE_TEST_TIMEOUT_MS);

  it(`${preset} turns POST into GET with an empty body after a 303 redirect`, async () => {
    const approval = new RecordingApprovalProvider();
    await withSession(approval, async (session) => {
      fixtureHits = [];
      const pending = session.act({
        requestId: `${preset}-post-303`,
        action: { type: "click", target: { name: "Follow see other" } },
      });
      await Promise.resolve();
      approval.release("approved");
      const clicked = await pending;
      expect(clicked.status).toBe("executed");
      await waitForHits(() => fixtureHits.some((hit) => hit.url.startsWith("/after303")));
      expect(fixtureHits.filter((hit) => hit.url.startsWith("/post303"))).toEqual([
        { url: "/post303", method: "POST", body: "data=payload123" },
      ]);
      expect(fixtureHits.filter((hit) => hit.url.startsWith("/after303"))).toEqual([
        { url: "/after303", method: "GET", body: "" },
      ]);
    });
  }, LIVE_TEST_TIMEOUT_MS);

  it(`${preset} does not replay a TOCTOU redirect onto a disallowed origin`, async () => {
    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      fixtureHits = [];
      toctouCount = 0;
      const before = evilHits;
      const clicked = await session.act({
        requestId: `${preset}-toctou-blank`,
        action: { type: "click", target: { name: "Toctou blank" } },
      });
      expect(["rejected", "error", "executed"]).toContain(clicked.status);
      await waitForHits(() => toctouCount >= 1);
      expect(toctouCount).toBe(1);
      expect(evilHits, "TOCTOU popup must not request the disallowed origin").toBe(before);
    });

    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      fixtureHits = [];
      toctouCount = 0;
      const before = evilHits;
      const navigated = await session.act({
        requestId: `${preset}-toctou-direct`,
        action: { type: "navigate", url: `${origin}/toctou` },
      });
      expect(["executed", "rejected", "error"]).toContain(navigated.status);
      await waitForHits(() => toctouCount >= 1);
      expect(toctouCount).toBe(1);
      expect(evilHits, "TOCTOU navigation must not request the disallowed origin").toBe(before);
    });
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);

  it(`${preset} follows a same-origin 2-hop redirect and caps redirect loops`, async () => {
    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const landed = await session.act({
        requestId: `${preset}-safe-chain`,
        action: { type: "navigate", url: `${origin}/safe1` },
      });
      expect(landed.status).toBe("executed");
      expect(landed.page?.url).toBe(`${origin}/safe-landed`);

      const observed = await session.observe({});
      expect("url" in observed).toBe(true);
      if ("url" in observed) {
        expect(observed.url).toBe(`${origin}/safe-landed`);
      }
    });

    await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
      const looped = await session.act({
        requestId: `${preset}-loop`,
        action: { type: "navigate", url: `${origin}/loop` },
      });
      expect(["rejected", "error"]).toContain(looped.status);
    });
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);

  it(`${preset} blocks a synchronous 4-popup burst across repeated clicks`, async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      await withSession(new ImmediateDeclineApprovalProvider(), async (session) => {
        const before = evilHits;
        const clicked = await session.act({
          requestId: `${preset}-burst-${iteration}`,
          action: { type: "click", target: { name: "Burst popups" } },
        });
        expect(["rejected", "error", "executed"]).toContain(clicked.status);
        await new Promise((resolve) => {
          setTimeout(resolve, 300);
        });
        expect(evilHits, `burst iteration ${iteration} must not request the disallowed origin`).toBe(before);
      });
    }
  }, LIVE_MULTI_SESSION_TIMEOUT_MS);
}

describe.skipIf(!availability.playwright)("Playwright Chromium session teardown", () => {
  it("closes cleanly during an in-flight click without unhandled rejections", async () => {
    const rejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      rejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    const fixture = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Close</title><button>Continue</button>");
    });
    const port = await listen(fixture);
    const origin = `http://127.0.0.1:${port}`;
    const live = new PlaywrightBrowserAdapter();
    try {
      await live.connect({ sessionId: "sess_pw_mid_click", headless: true });
      const navigated = await live.executeAction(
        { type: "navigate", url: `${origin}/` },
        { sessionId: "sess_pw_mid_click", intentId: "intent_close", actionId: "nav" },
      );
      expect(navigated.success).toBe(true);
      const snapshot = await live.captureSnapshot({ sessionId: "sess_pw_mid_click" });
      const button = snapshot.elements.find((element) => element.accessibleName === "Continue");
      expect(button).toBeDefined();
      void live.executeAction(
        { type: "click", fingerprint: button!.fingerprint },
        { sessionId: "sess_pw_mid_click", intentId: "intent_close", actionId: "click" },
      );
      await live.disconnect();
      await new Promise((resolve) => {
        setTimeout(resolve, 100);
      });
      expect(rejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      await live.disconnect().catch(() => undefined);
      await closeServer(fixture);
    }
  }, LIVE_TEST_TIMEOUT_MS);
});
