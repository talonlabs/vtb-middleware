import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOriginNavigationGuard, isAdapterError } from "@talonlabs/adapter-spi";
import { PlaywrightBrowserAdapter } from "../src/index.ts";
import { launchOwnedChromium } from "../src/owned-chromium.ts";

interface PlaywrightPageLike {
  // Marker type for an injected Playwright page.
}

interface PlaywrightContextLike {
  pages(): PlaywrightPageLike[];
  newPage(): Promise<PlaywrightPageLike>;
}

interface PlaywrightBrowserLike {
  newPage(): Promise<PlaywrightPageLike>;
  contexts(): PlaywrightContextLike[];
  newContext(): Promise<PlaywrightContextLike>;
  close(): Promise<void>;
}

interface PlaywrightModule {
  chromium: {
    executablePath(): string;
    launch(options: { headless?: boolean }): Promise<PlaywrightBrowserLike>;
    connectOverCDP(endpoint: string): Promise<PlaywrightBrowserLike>;
  };
}

async function loadPlaywright(): Promise<PlaywrightModule | null> {
  try {
    const playwright = (await import("playwright")) as PlaywrightModule;
    const browser = await playwright.chromium.launch({ headless: true });
    await browser.close();
    return playwright;
  } catch {
    return null;
  }
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

const playwright = await loadPlaywright();

describe.skipIf(!playwright)("injected Chromium navigation guard", () => {
  let fixture: Server;
  let evil: Server;
  let origin = "";
  let evilOrigin = "";
  let evilHits = 0;

  beforeAll(async () => {
    evil = createServer((_request: IncomingMessage, response: ServerResponse) => {
      evilHits += 1;
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Evil</title>");
    });
    const evilPort = await listen(evil);
    evilOrigin = `http://127.0.0.1:${evilPort}`;
    fixture = createServer((request, response) => {
      const url = request.url ?? "/";
      if (url.startsWith("/blocked303")) {
        response.writeHead(303, { location: `${evilOrigin}/x303` });
        response.end();
        return;
      }
      if (url.startsWith("/blocked")) {
        response.writeHead(302, { location: `${evilOrigin}/x` });
        response.end();
        return;
      }
      if (url.startsWith("/allowed")) {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>Allowed</title>");
        return;
      }
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(`<!doctype html><title>Home</title>
        <button onclick="window.open('/blocked303')">Open 303</button>
        <a href="/blocked" target="_blank">Blank redirect</a>
        <button onclick="for (let i = 0; i < 4; i++) window.open(i % 2 ? '/blocked' : '/allowed', 'p' + i)">Burst popups</button>`);
    });
    const port = await listen(fixture);
    origin = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await closeServer(fixture);
    await closeServer(evil);
  });

  it("fails closed when an injected Chromium page has a navigation guard and no cdpEndpoint", async () => {
    const browser = await playwright!.chromium.launch({ headless: true });
    const page = await browser.newPage();
    const adapter = new PlaywrightBrowserAdapter({ page: page as never });
    try {
      await adapter.setNavigationGuard(createOriginNavigationGuard([origin]));
      await expect(adapter.connect({ sessionId: "sess_injected_closed", headless: true })).rejects.toSatisfy(
        (error: unknown) =>
          isAdapterError(error) &&
          error.code === "NAVIGATION_FAILED" &&
          error.message.includes("cdpEndpoint"),
      );
    } finally {
      await adapter.disconnect().catch(() => undefined);
      await browser.close();
    }
  });

  it("blocks injected-page popups when an explicit cdpEndpoint is provided", async () => {
    const owned = await launchOwnedChromium({
      executablePath: playwright!.chromium.executablePath(),
      headless: true,
    });
    const browser = await playwright!.chromium.connectOverCDP(owned.wsEndpoint);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());
    const adapter = new PlaywrightBrowserAdapter({
      page: page as never,
      context: context as never,
      cdpEndpoint: owned.wsEndpoint,
    });
    try {
      await adapter.setNavigationGuard(createOriginNavigationGuard([origin]));
      await adapter.connect({ sessionId: "sess_injected_cdp", headless: true });
      await adapter.executeAction(
        { type: "navigate", url: `${origin}/` },
        { sessionId: "sess_injected_cdp", intentId: "intent_injected", actionId: "nav" },
      );

      const cases = ["Open 303", "Blank redirect", "Burst popups"];
      for (const name of cases) {
        const before = evilHits;
        const snapshot = await adapter.captureSnapshot({ sessionId: "sess_injected_cdp" });
        const target = snapshot.elements.find((element) => element.accessibleName === name);
        expect(target).toBeDefined();
        await adapter.executeAction(
          { type: "click", fingerprint: target!.fingerprint },
          { sessionId: "sess_injected_cdp", intentId: "intent_injected", actionId: `click_${name}` },
        );
        await new Promise((resolve) => {
          setTimeout(resolve, 300);
        });
        expect(evilHits, `${name} must not request the disallowed origin`).toBe(before);
        await adapter.executeAction(
          { type: "navigate", url: `${origin}/` },
          { sessionId: "sess_injected_cdp", intentId: "intent_injected", actionId: `nav_${name}` },
        );
      }
    } finally {
      await adapter.disconnect().catch(() => undefined);
      await browser.close().catch(() => undefined);
      await owned.close();
    }
  }, 30_000);
});
