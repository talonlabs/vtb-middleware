import { createServer, type Server } from "node:http";
import { AdapterError, createOriginNavigationGuard } from "@talonlabs/adapter-spi";
import { afterEach, describe, expect, it } from "vitest";
import {
  CdpPage,
  CdpProtocolError,
  InvalidOptionError,
  NotInteractableError,
  NotSelectElementError,
  StaleElementError,
  WebSocketCdpTransport,
  isDetachedCdpError,
  mapCdpError,
  openCdpPage,
  resolveCdpEndpoint,
} from "../src/index.ts";
import { FakeCdpTransport } from "./fake-cdp-transport.ts";

const ONE_BY_ONE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function valueResult(value: unknown): Record<string, unknown> {
  return { result: { type: "object", value } };
}

function evaluateExpressions(transport: FakeCdpTransport): string[] {
  return transport.sent
    .filter((command) => command.method === "Runtime.evaluate")
    .map((command) => String(command.params.expression ?? ""));
}

describe("CdpPage over CDP transport", () => {
  it("clicks via Input.dispatchMouseEvent after hit testing and re-checking the point", async () => {
    const transport = new FakeCdpTransport();
    let evaluations = 0;
    transport.handlers.set("Runtime.evaluate", () => {
      evaluations += 1;
      if (evaluations === 1) {
        return valueResult({ status: "ok", x: 120.5, y: 64.25 });
      }
      return valueResult({ status: "ok" });
    });
    const page = new CdpPage({ transport, sessionId: "session_1" });
    await page.click("h1_1");

    expect(evaluations).toBe(2);
    const mouseEvents = transport.sent.filter(
      (command) => command.method === "Input.dispatchMouseEvent",
    );
    expect(mouseEvents.map((command) => command.params.type)).toEqual([
      "mouseMoved",
      "mousePressed",
      "mouseReleased",
    ]);
    expect(mouseEvents[1]?.params).toMatchObject({
      x: 120.5,
      y: 64.25,
      button: "left",
      clickCount: 1,
    });
    expect(mouseEvents[0]?.sessionId).toBe("session_1");
    expect(evaluateExpressions(transport)[0]).toContain("h1_1");
    expect(evaluateExpressions(transport)[0]).toContain("elementFromPoint");
  });

  it("fails closed when the handle is stale or another element would receive the click", async () => {
    const staleTransport = new FakeCdpTransport();
    staleTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({
        status: "stale",
        message: "Stale element reference: element is not attached to the document",
      }),
    );
    const stalePage = new CdpPage({ transport: staleTransport });
    await expect(stalePage.click("h1_1")).rejects.toBeInstanceOf(StaleElementError);
    expect(
      staleTransport.sent.some((command) => command.method === "Input.dispatchMouseEvent"),
    ).toBe(false);
    expect(isDetachedCdpError(new StaleElementError())).toBe(true);

    const obscuredTransport = new FakeCdpTransport();
    obscuredTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({ status: "not_interactable", message: "Element is obscured at the click point." }),
    );
    const obscuredPage = new CdpPage({ transport: obscuredTransport });
    await expect(obscuredPage.click("h1_1")).rejects.toBeInstanceOf(NotInteractableError);
    expect(
      obscuredTransport.sent.some((command) => command.method === "Input.dispatchMouseEvent"),
    ).toBe(false);

    const movedTransport = new FakeCdpTransport();
    let call = 0;
    movedTransport.handlers.set("Runtime.evaluate", () => {
      call += 1;
      if (call === 1) {
        return valueResult({ status: "ok", x: 10, y: 10 });
      }
      return valueResult({
        status: "not_interactable",
        message: "Element moved or is obscured at the click point.",
      });
    });
    const movedPage = new CdpPage({ transport: movedTransport });
    await expect(movedPage.click("h1_1")).rejects.toBeInstanceOf(NotInteractableError);
    expect(
      movedTransport.sent.some((command) => command.method === "Input.dispatchMouseEvent"),
    ).toBe(false);
  });

  it("types with Input.insertText and supports append and clearing", async () => {
    const transport = new FakeCdpTransport();
    transport.handlers.set("Runtime.evaluate", () =>
      valueResult({ status: "ok", mode: "selection" }),
    );
    const page = new CdpPage({ transport });
    await page.typeText("h1_1", "laptops", true);
    expect(
      transport.sent.find((command) => command.method === "Input.insertText")?.params,
    ).toEqual({ text: "laptops" });
    expect(
      transport.sent.some(
        (command) =>
          command.method === "Input.dispatchKeyEvent" && command.params.key === "Backspace",
      ),
    ).toBe(false);

    const clearEmptyTransport = new FakeCdpTransport();
    clearEmptyTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({ status: "ok", mode: "selection" }),
    );
    const clearEmptyPage = new CdpPage({ transport: clearEmptyTransport });
    await clearEmptyPage.typeText("h1_1", "", true);
    const keyEvents = clearEmptyTransport.sent.filter(
      (command) => command.method === "Input.dispatchKeyEvent",
    );
    expect(keyEvents.map((command) => command.params.key)).toEqual(["Backspace", "Backspace"]);
    expect(
      clearEmptyTransport.sent.some((command) => command.method === "Input.insertText"),
    ).toBe(false);

    const appendTransport = new FakeCdpTransport();
    appendTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({ status: "ok", mode: "append", needsEndKey: true }),
    );
    const appendPage = new CdpPage({ transport: appendTransport });
    await appendPage.typeText("h1_1", "more", false);
    expect(
      appendTransport.sent
        .filter((command) => command.method !== "Runtime.evaluate")
        .map((command) => command.method),
    ).toEqual([
      "Input.dispatchKeyEvent",
      "Input.dispatchKeyEvent",
      "Input.insertText",
    ]);
    expect(
      appendTransport.sent.find((command) => command.method === "Input.insertText")?.params,
    ).toEqual({ text: "more" });
  });

  it("selects native options and classifies non-select or invalid-option failures", async () => {
    const okTransport = new FakeCdpTransport();
    okTransport.handlers.set("Runtime.evaluate", () => valueResult({ status: "ok" }));
    const okPage = new CdpPage({ transport: okTransport });
    await okPage.selectNative("h1_1", "CN");
    expect(evaluateExpressions(okTransport)[0]).toContain('"CN"');

    const notSelectTransport = new FakeCdpTransport();
    notSelectTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({ status: "not_select", message: "Element is not a <select> element" }),
    );
    const notSelectPage = new CdpPage({ transport: notSelectTransport });
    await expect(notSelectPage.selectNative("h1_1", "CN")).rejects.toBeInstanceOf(
      NotSelectElementError,
    );
    await expect(notSelectPage.selectNative("h1_1", "CN")).rejects.toSatisfy((error: unknown) => {
      const mapped = mapCdpError(error);
      return mapped.code === "ELEMENT_NOT_INTERACTABLE";
    });

    const invalidTransport = new FakeCdpTransport();
    invalidTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({ status: "invalid_option", message: 'Unknown option "XX".' }),
    );
    const invalidPage = new CdpPage({ transport: invalidTransport });
    await expect(invalidPage.selectNative("h1_1", "XX")).rejects.toBeInstanceOf(
      InvalidOptionError,
    );
    await expect(invalidPage.selectNative("h1_1", "XX")).rejects.toSatisfy((error: unknown) => {
      return mapCdpError(error).code === "INVALID_ACTION";
    });
  });

  it("scrolls with Input.dispatchMouseEvent mouseWheel using the viewport center", async () => {
    const transport = new FakeCdpTransport();
    transport.handlers.set("Runtime.evaluate", () =>
      valueResult({ url: "https://example.test/", title: "Example", width: 800, height: 600 }),
    );
    const page = new CdpPage({ transport });
    await page.scroll("down", 120);
    const wheel = transport.sent.find(
      (command) =>
        command.method === "Input.dispatchMouseEvent" && command.params.type === "mouseWheel",
    );
    expect(wheel?.params).toMatchObject({ x: 400, y: 300, deltaX: 0, deltaY: 120 });

    await page.scroll("left", 50);
    const wheels = transport.sent.filter(
      (command) =>
        command.method === "Input.dispatchMouseEvent" && command.params.type === "mouseWheel",
    );
    expect(wheels[1]?.params).toMatchObject({ deltaX: -50, deltaY: 0 });
  });

  it("navigates, waits for load, and maps navigation errors and timeouts", async () => {
    const transport = new FakeCdpTransport();
    const page = new CdpPage({ transport, sessionId: "session_1" });
    await page.navigate("https://example.test/next");
    expect(transport.sent.some((command) => command.method === "Page.enable")).toBe(true);
    expect(
      transport.sent.find((command) => command.method === "Page.navigate")?.params,
    ).toEqual({ url: "https://example.test/next" });

    const errorTransport = new FakeCdpTransport();
    errorTransport.handlers.set("Page.navigate", () => ({
      errorText: "net::ERR_NAME_NOT_RESOLVED",
    }));
    const errorPage = new CdpPage({ transport: errorTransport });
    await expect(errorPage.navigate("https://nope.invalid/")).rejects.toBeInstanceOf(
      AdapterError,
    );
    await expect(errorPage.navigate("https://nope.invalid/")).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AdapterError && error.code === "NAVIGATION_FAILED",
    );

    const timeoutTransport = new FakeCdpTransport();
    timeoutTransport.handlers.set("Page.navigate", () => ({ frameId: "frame_1" }));
    const timeoutPage = new CdpPage({ transport: timeoutTransport, timeoutMs: 30 });
    await expect(timeoutPage.navigate("https://example.test/slow")).rejects.toSatisfy(
      (error: unknown) => error instanceof AdapterError && error.code === "TIMEOUT",
    );

    await expect(page.navigate("file:///etc/passwd")).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AdapterError && error.code === "NAVIGATION_FAILED",
    );
  });

  it("extracts snapshots and rejects malformed extraction payloads", async () => {
    const transport = new FakeCdpTransport();
    const extracted = {
      url: "https://example.test/",
      title: "Example",
      viewport: { width: 800, height: 600 },
      pageLanguage: "en",
      elements: [
        {
          elementId: "el_submit",
          handleId: "h1_1",
          role: "button",
          accessibleName: "Submit",
          text: "Submit",
          tagName: "button",
          attributes: { id: "submit" },
          boundingBox: { x: 0, y: 0, width: 10, height: 10 },
          visible: true,
          enabled: true,
          focused: false,
          selector: "#submit",
        },
      ],
    };
    transport.handlers.set("Runtime.evaluate", () => valueResult(extracted));
    const page = new CdpPage({ transport });
    const result = await page.extractInteractiveElements({ includeHidden: false });
    expect(result.title).toBe("Example");
    expect(result.elements[0]?.handleId).toBe("h1_1");
    const expression = evaluateExpressions(transport)[0] ?? "";
    expect(expression).toContain("__vtbCdpHandles");
    expect(expression).toContain('"includeHidden":false');

    const malformedTransport = new FakeCdpTransport();
    malformedTransport.handlers.set("Runtime.evaluate", () => valueResult({ nope: true }));
    const malformedPage = new CdpPage({ transport: malformedTransport });
    await expect(
      malformedPage.extractInteractiveElements({ includeHidden: false }),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AdapterError && error.code === "SNAPSHOT_FAILED",
    );

    const exceptionTransport = new FakeCdpTransport();
    exceptionTransport.handlers.set("Runtime.evaluate", () => ({
      exceptionDetails: {
        text: "Uncaught",
        exception: { description: "Error: snapshot failed" },
      },
    }));
    const exceptionPage = new CdpPage({ transport: exceptionTransport });
    await expect(
      exceptionPage.extractInteractiveElements({ includeHidden: false }),
    ).rejects.toThrow("Error: snapshot failed");
  });

  it("captures viewport and full-page screenshots over Page.captureScreenshot", async () => {
    const transport = new FakeCdpTransport();
    transport.handlers.set("Page.captureScreenshot", () => ({
      data: ONE_BY_ONE_PNG_BASE64,
    }));
    transport.handlers.set("Page.getLayoutMetrics", () => ({
      cssContentSize: { width: 1440, height: 2200 },
    }));
    const page = new CdpPage({ transport });
    const viewportShot = await page.screenshot({ fullPage: false });
    expect(Buffer.from(viewportShot).subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    expect(transport.sent.some((command) => command.method === "Page.getLayoutMetrics")).toBe(
      false,
    );

    await page.screenshot({ fullPage: true });
    const calls = transport.sent.filter(
      (command) => command.method === "Page.captureScreenshot",
    );
    expect(calls[1]?.params).toMatchObject({
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: 1440, height: 2200, scale: 1 },
    });

    const emptyTransport = new FakeCdpTransport();
    emptyTransport.handlers.set("Page.captureScreenshot", () => ({ data: "" }));
    const emptyPage = new CdpPage({ transport: emptyTransport });
    await expect(emptyPage.screenshot()).rejects.toSatisfy(
      (error: unknown) => error instanceof AdapterError && error.code === "SCREENSHOT_FAILED",
    );
  });

  it("reports page info and evaluates the current URL and title", async () => {
    const transport = new FakeCdpTransport();
    transport.handlers.set("Runtime.evaluate", () =>
      valueResult({ url: "https://example.test/page", title: "Page", width: 1024, height: 768 }),
    );
    const page = new CdpPage({ transport });
    const info = await page.pageInfo();
    expect(info).toEqual({
      url: "https://example.test/page",
      title: "Page",
      viewport: { width: 1024, height: 768 },
    });
  });
});

describe("CDP connection and endpoint resolution", () => {
  const servers: Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (!server) {
        continue;
      }
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });

  async function waitFor(predicate: () => boolean, timeoutMs = 500): Promise<void> {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > timeoutMs) {
        throw new Error("Timed out waiting for CDP navigation guard commands.");
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  function startJsonServer(routes: Record<string, unknown>): Promise<string> {
    const server = createServer((request, response) => {
      const body = routes[request.url ?? ""];
      if (body === undefined) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end("{}");
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    });
    servers.push(server);
    const { promise, resolve } = Promise.withResolvers<string>();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve(`http://127.0.0.1:${port}`);
    });
    return promise;
  }

  it("creates and attaches a browser target when the transport is browser-level", async () => {
    const transport = new FakeCdpTransport();
    const opened = await openCdpPage({ transport, timeoutMs: 100 });
    expect(opened.sessionId).toBe("session_1");
    expect(opened.targetId).toBe("target_1");
    transport.handlers.set("Runtime.evaluate", () =>
      valueResult({ url: "about:blank", title: "", width: 800, height: 600 }),
    );
    await opened.page.pageInfo();
    expect(
      transport.sent.find((command) => command.method === "Runtime.evaluate")?.sessionId,
    ).toBe("session_1");
    await opened.close();
    expect(
      transport.sent.find((command) => command.method === "Target.closeTarget")?.params,
    ).toEqual({ targetId: "target_1" });
    expect(transport.closed).toBe(false);
  });

  it("closes the transport when requested and falls back to page-level sessions", async () => {
    const transport = new FakeCdpTransport();
    const opened = await openCdpPage({ transport, timeoutMs: 100, closeTransport: true });
    await opened.close();
    expect(transport.closed).toBe(true);

    const pageLevelTransport = new FakeCdpTransport();
    pageLevelTransport.handlers.set("Target.getTargets", () => {
      throw new CdpProtocolError("'Target.getTargets' wasn't found", -32601);
    });
    const pageLevel = await openCdpPage({ transport: pageLevelTransport });
    expect(pageLevel.sessionId).toBeUndefined();
    pageLevelTransport.handlers.set("Runtime.evaluate", () =>
      valueResult({ url: "about:blank", title: "", width: 800, height: 600 }),
    );
    await pageLevel.page.pageInfo();
    expect(
      pageLevelTransport.sent.find((command) => command.method === "Runtime.evaluate")
        ?.sessionId,
    ).toBeUndefined();
  });

  it("resolves HTTP endpoints through /json/version and /json/list", async () => {
    const browserServerUrl = await startJsonServer({
      "/json/version": {
        webSocketDebuggerUrl: "ws://127.0.0.1:9/devtools/browser/browser_1",
      },
    });
    await expect(resolveCdpEndpoint(browserServerUrl)).resolves.toEqual({
      url: "ws://127.0.0.1:9/devtools/browser/browser_1",
      pageLevel: false,
    });

    const pageServerUrl = await startJsonServer({
      "/json/list": [
        {
          type: "page",
          id: "page_1",
          webSocketDebuggerUrl: "ws://127.0.0.1:9/devtools/page/page_1",
        },
      ],
    });
    await expect(resolveCdpEndpoint(pageServerUrl)).resolves.toEqual({
      url: "ws://127.0.0.1:9/devtools/page/page_1",
      pageLevel: true,
      targetId: "page_1",
    });

    const missingUrl = await startJsonServer({});
    await expect(resolveCdpEndpoint(missingUrl)).rejects.toSatisfy(
      (error: unknown) => error instanceof AdapterError && error.code === "NOT_CONNECTED",
    );

    await expect(
      resolveCdpEndpoint("ws://127.0.0.1:9222/devtools/browser/direct"),
    ).resolves.toEqual({
      url: "ws://127.0.0.1:9222/devtools/browser/direct",
      pageLevel: false,
    });
    await expect(resolveCdpEndpoint("ftp://127.0.0.1:9222")).rejects.toBeInstanceOf(
      AdapterError,
    );
  });

  it("exposes a WebSocket transport constructor for real CDP endpoints", () => {
    expect(typeof WebSocketCdpTransport.connect).toBe("function");
  });

  it("intercepts popup document requests on auto-attached sessions before they continue", async () => {
    const transport = new FakeCdpTransport();
    const page = new CdpPage({ transport, sessionId: "session_1" });
    await page.installNavigationGuard(createOriginNavigationGuard(["https://example.test"]));

    expect(transport.sent.some((command) => command.method === "Target.setAutoAttach")).toBe(true);

    transport.emit({
      method: "Target.attachedToTarget",
      params: {
        sessionId: "session_popup",
        waitingForDebugger: true,
        targetInfo: { targetId: "target_popup", type: "page", url: "about:blank" },
      },
    });
    await waitFor(() =>
      transport.sent.some(
        (command) =>
          command.method === "Runtime.runIfWaitingForDebugger" && command.sessionId === "session_popup",
      ),
    );

    expect(
      transport.sent.some(
        (command) => command.method === "Fetch.enable" && command.sessionId === "session_popup",
      ),
    ).toBe(true);

    transport.emit({
      method: "Fetch.requestPaused",
      sessionId: "session_popup",
      params: {
        requestId: "req_popup",
        resourceType: "Document",
        request: { url: "https://evil.test/stolen" },
      },
    });
    await waitFor(() =>
      transport.sent.some(
        (command) =>
          command.method === "Fetch.failRequest" &&
          command.sessionId === "session_popup" &&
          command.params.requestId === "req_popup",
      ),
    );

    expect(
      transport.sent.some(
        (command) =>
          command.method === "Fetch.failRequest" &&
          command.sessionId === "session_popup" &&
          command.params.requestId === "req_popup",
      ),
    ).toBe(true);
    expect(
      transport.sent.some(
        (command) =>
          command.method === "Fetch.continueRequest" &&
          command.sessionId === "session_popup" &&
          command.params.requestId === "req_popup",
      ),
    ).toBe(false);
    await waitFor(() =>
      transport.sent.some(
        (command) => command.method === "Target.closeTarget" && command.params.targetId === "target_popup",
      ),
    );
  });
});
