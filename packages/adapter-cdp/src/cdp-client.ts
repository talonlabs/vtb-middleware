import {
  AdapterError,
  evaluateNavigation,
  type NavigationGuard,
} from "@talonlabs/adapter-spi";
import { createDeferred } from "./deferred.js";
import {
  CdpProtocolError,
  InvalidOptionError,
  NotInteractableError,
  NotSelectElementError,
  StaleElementError,
  errorMessage,
  raceAbort,
  throwIfAborted,
} from "./errors.js";
import type {
  CdpEvent,
  CdpPageInfo,
  CdpPageLike,
  CdpScreenshotOptions,
  CdpScrollDirection,
  CdpTransport,
} from "./page.js";
import {
  extractInteractiveElementsExpression,
  type ExtractedCdpPage,
} from "./snapshot.js";

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: unknown) => void;
  method: string;
}

interface RuntimeRemoteObject {
  type?: string;
  value?: unknown;
  description?: string;
}

interface RuntimeExceptionDetails {
  text?: string;
  exception?: {
    description?: string;
    value?: unknown;
  };
}

interface RuntimeEvaluateResult {
  result?: RuntimeRemoteObject;
  exceptionDetails?: RuntimeExceptionDetails;
}

interface HandleStatusResult {
  status?: string;
  message?: string;
  x?: number;
  y?: number;
  mode?: string;
  needsEndKey?: boolean;
}

export class WebSocketCdpTransport implements CdpTransport {
  private readonly socket: WebSocket;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly listeners = new Set<(event: CdpEvent) => void>();
  private nextId = 1;
  private closed = false;

  static async connect(url: string, timeoutMs = 10_000): Promise<WebSocketCdpTransport> {
    const WebSocketConstructor = await resolveWebSocketConstructor();
    const { promise, resolve, reject } = createDeferred<WebSocketCdpTransport>();
    let socket: WebSocket;
    try {
      socket = new WebSocketConstructor(url);
    } catch (error) {
      throw new AdapterError(
        "NOT_CONNECTED",
        `Unable to open CDP WebSocket at ${url}: ${errorMessage(error)}`,
      );
    }
    const timer = setTimeout(() => {
      cleanup();
      try {
        socket.close();
      } catch {
        // The socket may already be closed.
      }
      reject(new AdapterError("TIMEOUT", `Timed out connecting to CDP at ${url}.`, true));
    }, timeoutMs);
    const onOpen = () => {
      cleanup();
      resolve(new WebSocketCdpTransport(socket));
    };
    const onError = () => {
      cleanup();
      reject(new AdapterError("NOT_CONNECTED", `Failed to connect to CDP at ${url}.`));
    };
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("error", onError);
    };
    socket.addEventListener("open", onOpen, { once: true });
    socket.addEventListener("error", onError, { once: true });
    return promise;
  }

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event: MessageEvent) => {
      this.handleMessage(event.data);
    });
    socket.addEventListener("close", () => {
      this.handleClose();
    });
    socket.addEventListener("error", () => {
      // A close event follows transport errors and rejects pending requests.
    });
  }

  send(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new AdapterError("NOT_CONNECTED", "CDP transport is closed."));
    }
    const id = this.nextId;
    this.nextId += 1;
    const message: Record<string, unknown> = { id, method };
    if (params) {
      message.params = params;
    }
    if (sessionId) {
      message.sessionId = sessionId;
    }
    const { promise, resolve, reject } = createDeferred<Record<string, unknown>>();
    this.pending.set(id, { resolve, reject, method });
    try {
      this.socket.send(JSON.stringify(message));
    } catch (error) {
      this.pending.delete(id);
      reject(error);
    }
    return promise;
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    try {
      this.socket.close();
    } catch {
      // Closing an already-broken WebSocket is best-effort.
    }
    this.rejectPending(new AdapterError("NOT_CONNECTED", "CDP transport closed."));
    this.listeners.clear();
  }

  private handleMessage(data: unknown): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(typeof data === "string" ? data : String(data));
    } catch {
      return;
    }
    if (!parsed || typeof parsed !== "object") {
      return;
    }
    const message = parsed as Record<string, unknown>;
    if (typeof message.id === "number") {
      const pending = this.pending.get(message.id);
      if (!pending) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error && typeof message.error === "object") {
        const error = message.error as { code?: number; message?: string; data?: string };
        pending.reject(
          new CdpProtocolError(
            error.message ?? `${pending.method} failed`,
            error.code,
            error.data,
          ),
        );
        return;
      }
      const result =
        message.result && typeof message.result === "object"
          ? (message.result as Record<string, unknown>)
          : {};
      pending.resolve(result);
      return;
    }
    if (typeof message.method === "string") {
      const event: CdpEvent = {
        method: message.method,
        params:
          message.params && typeof message.params === "object"
            ? (message.params as Record<string, unknown>)
            : {},
      };
      if (typeof message.sessionId === "string") {
        event.sessionId = message.sessionId;
      }
      for (const listener of this.listeners) {
        listener(event);
      }
    }
  }

  private handleClose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.rejectPending(new AdapterError("NOT_CONNECTED", "CDP WebSocket closed."));
  }

  private rejectPending(error: Error): void {
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const request of pending) {
      request.reject(error);
    }
  }
}

export interface ResolvedCdpEndpoint {
  url: string;
  pageLevel: boolean;
  targetId?: string;
}

async function fetchJson(
  url: string,
  timeoutMs: number,
): Promise<Record<string, unknown> | unknown[] | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return null;
    }
    const parsed: unknown = await response.json();
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, unknown> | unknown[];
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveCdpEndpoint(
  endpoint: string,
  timeoutMs = 5_000,
): Promise<ResolvedCdpEndpoint> {
  if (endpoint.startsWith("ws://") || endpoint.startsWith("wss://")) {
    return { url: endpoint, pageLevel: false };
  }
  if (!/^https?:\/\//.test(endpoint)) {
    throw new AdapterError("NOT_CONNECTED", `Unsupported CDP endpoint: ${endpoint}`);
  }
  const base = endpoint.replace(/\/+$/, "");
  const version = await fetchJson(`${base}/json/version`, timeoutMs);
  if (version && !Array.isArray(version)) {
    const browserSocket = version.webSocketDebuggerUrl;
    if (typeof browserSocket === "string" && browserSocket.length > 0) {
      return { url: browserSocket, pageLevel: false };
    }
  }
  const list = await fetchJson(`${base}/json/list`, timeoutMs);
  if (Array.isArray(list)) {
    for (const candidate of list) {
      if (!candidate || typeof candidate !== "object") {
        continue;
      }
      const entry = candidate as Record<string, unknown>;
      const socket = entry.webSocketDebuggerUrl;
      if (entry.type === "page" && typeof socket === "string" && socket.length > 0) {
        return {
          url: socket,
          pageLevel: true,
          ...(typeof entry.id === "string" ? { targetId: entry.id } : {}),
        };
      }
    }
  }
  throw new AdapterError(
    "NOT_CONNECTED",
    `CDP endpoint ${endpoint} did not expose a WebSocket debugger URL.`,
  );
}

export interface CdpPageOptions {
  transport: CdpTransport;
  sessionId?: string;
  timeoutMs?: number;
}

export class CdpPage implements CdpPageLike {
  private readonly transport: CdpTransport;
  private readonly sessionId: string | undefined;
  private readonly timeoutMs: number;
  private pageEnabledPromise: Promise<void> | null = null;
  private navigationGuard: NavigationGuard | null = null;
  private navigationUnsubscribe: (() => void) | null = null;
  private lastKnownUrl = "about:blank";
  private readonly attachedTargets = new Map<string, string>();

  constructor(options: CdpPageOptions) {
    this.transport = options.transport;
    this.sessionId = options.sessionId;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async installNavigationGuard(guard: NavigationGuard | null): Promise<void> {
    this.navigationGuard = guard;
    this.navigationUnsubscribe?.();
    this.navigationUnsubscribe = null;
    if (!guard) {
      try {
        await this.send("Fetch.disable");
      } catch {
        // Fetch may not have been enabled.
      }
      try {
        await this.send("Target.setAutoAttach", {
          autoAttach: false,
          waitForDebuggerOnStart: false,
          flatten: true,
        });
      } catch {
        // Auto-attach is unavailable on some page-level sockets.
      }
      try {
        await this.transport.send("Target.setAutoAttach", {
          autoAttach: false,
          waitForDebuggerOnStart: false,
          flatten: true,
        });
      } catch {
        // Page-level sockets cannot configure browser auto-attach.
      }
      this.attachedTargets.clear();
      return;
    }
    await this.ensurePageEnabled();
    try {
      await this.send("Target.setDiscoverTargets", { discover: true });
    } catch {
      // Target discovery is unavailable on some page-level sockets.
    }
    try {
      await this.send("Target.setAutoAttach", {
        autoAttach: true,
        waitForDebuggerOnStart: true,
        flatten: true,
      });
    } catch {
      // Auto-attach is unavailable on some page-level sockets.
    }
    try {
      // Browser-level auto-attach pauses popup targets before their first request.
      await this.transport.send("Target.setAutoAttach", {
        autoAttach: true,
        waitForDebuggerOnStart: true,
        flatten: true,
      });
    } catch {
      // Page-level sockets cannot configure browser auto-attach.
    }
    await this.send("Fetch.enable", {
      patterns: [{ urlPattern: "*", requestStage: "Request" }],
    });
    this.navigationUnsubscribe = this.transport.onEvent((event) => {
      void this.handleNavigationEvent(event);
    });
  }

  private async handleNavigationEvent(event: CdpEvent): Promise<void> {
    if (event.method === "Target.attachedToTarget") {
      await this.handleAttachedTarget(event);
      return;
    }
    if (event.method === "Target.targetInfoChanged") {
      const info =
        event.params.targetInfo && typeof event.params.targetInfo === "object"
          ? (event.params.targetInfo as { url?: unknown; targetId?: unknown; type?: unknown; openerId?: unknown })
          : {};
      const url = typeof info.url === "string" ? info.url : "";
      const targetId = typeof info.targetId === "string" ? info.targetId : "";
      const type = typeof info.type === "string" ? info.type : "page";
      const openerId = typeof info.openerId === "string" ? info.openerId : "";
      if (url && type === "page" && openerId) {
        try {
          evaluateNavigation(this.navigationGuard, {
            url,
            kind: "popup",
            currentUrl: this.lastKnownUrl,
          });
        } catch {
          if (targetId) {
            try {
              await this.send("Target.closeTarget", { targetId });
            } catch {
              // Closing a blocked popup is best-effort.
            }
          }
        }
      }
      return;
    }
    if (event.method === "Fetch.requestPaused") {
      const requestId = typeof event.params.requestId === "string" ? event.params.requestId : "";
      const request = event.params.request;
      const url =
        request && typeof request === "object" && typeof (request as { url?: unknown }).url === "string"
          ? (request as { url: string }).url
          : "";
      const resourceType = typeof event.params.resourceType === "string" ? event.params.resourceType : "";
      const isDocument = resourceType === "Document";
      const sessionId = event.sessionId ?? this.sessionId;
      if (!requestId) {
        return;
      }
      try {
        if (isDocument && url) {
          const redirected = typeof event.params.redirectedRequestId === "string";
          const popup = Boolean(sessionId && this.sessionId && sessionId !== this.sessionId);
          evaluateNavigation(this.navigationGuard, {
            url,
            kind: popup ? "popup" : redirected ? "redirect" : "navigate",
            currentUrl: this.lastKnownUrl,
          });
        }
        await this.sendToSession("Fetch.continueRequest", { requestId }, sessionId);
      } catch {
        try {
          await this.sendToSession(
            "Fetch.failRequest",
            { requestId, errorReason: "BlockedByClient" },
            sessionId,
          );
        } catch {
          // The paused request may already have been resolved.
        }
        const targetId = sessionId ? this.attachedTargets.get(sessionId) : undefined;
        if (targetId) {
          try {
            await this.send("Target.closeTarget", { targetId });
          } catch {
            // Closing a blocked popup is best-effort.
          }
        }
      }
      return;
    }
    if (event.method === "Target.targetCreated" || event.method === "Page.windowOpen") {
      const info =
        event.params.targetInfo && typeof event.params.targetInfo === "object"
          ? (event.params.targetInfo as {
              url?: unknown;
              targetId?: unknown;
              type?: unknown;
              openerId?: unknown;
            })
          : event.params;
      const url = typeof info.url === "string" ? info.url : "";
      const targetId = typeof info.targetId === "string" ? info.targetId : "";
      const type = typeof info.type === "string" ? info.type : "page";
      const openerId =
        info && typeof info === "object" && typeof (info as { openerId?: unknown }).openerId === "string"
          ? (info as { openerId: string }).openerId
          : "";
      if (type !== "page") {
        return;
      }
      if (url && (openerId || event.method === "Page.windowOpen")) {
        try {
          evaluateNavigation(this.navigationGuard, {
            url,
            kind: "popup",
            currentUrl: this.lastKnownUrl,
          });
        } catch {
          if (targetId) {
            try {
              await this.send("Target.closeTarget", { targetId });
            } catch {
              // Closing a blocked popup is best-effort.
            }
          }
          return;
        }
      }
      if (targetId && openerId && event.method === "Target.targetCreated") {
        try {
          await this.transport.send("Target.attachToTarget", { targetId, flatten: true });
        } catch {
          // Auto-attach may already have attached this popup.
        }
      }
    }
  }

  private async handleAttachedTarget(event: CdpEvent): Promise<void> {
    const sessionId = typeof event.params.sessionId === "string" ? event.params.sessionId : "";
    const waiting = event.params.waitingForDebugger === true;
    const info =
      event.params.targetInfo && typeof event.params.targetInfo === "object"
        ? (event.params.targetInfo as { url?: unknown; targetId?: unknown; type?: unknown })
        : {};
    const targetId = typeof info.targetId === "string" ? info.targetId : "";
    const type = typeof info.type === "string" ? info.type : "page";
    const url = typeof info.url === "string" ? info.url : "";
    try {
      if (sessionId && sessionId !== this.sessionId && (type === "page" || type === "iframe")) {
        if (targetId) {
          this.attachedTargets.set(sessionId, targetId);
        }
        await this.sendToSession(
          "Fetch.enable",
          { patterns: [{ urlPattern: "*", requestStage: "Request" }] },
          sessionId,
        );
        if (url && url !== "about:blank") {
          try {
            evaluateNavigation(this.navigationGuard, {
              url,
              kind: "popup",
              currentUrl: this.lastKnownUrl,
            });
          } catch {
            if (targetId) {
              await this.send("Target.closeTarget", { targetId });
            }
          }
        }
      }
    } catch {
      if (targetId) {
        try {
          await this.send("Target.closeTarget", { targetId });
        } catch {
          // Closing a blocked popup is best-effort.
        }
      }
    } finally {
      if (waiting && sessionId) {
        try {
          await this.sendToSession("Runtime.runIfWaitingForDebugger", {}, sessionId);
        } catch {
          // The target may already have been closed.
        }
      }
    }
  }

  async extractInteractiveElements(options: {
    includeHidden: boolean;
  }): Promise<ExtractedCdpPage> {
    const expression = extractInteractiveElementsExpression(options.includeHidden);
    const value = await this.evaluateValue<ExtractedCdpPage>(expression);
    if (!value || typeof value !== "object" || !Array.isArray(value.elements)) {
      throw new AdapterError(
        "SNAPSHOT_FAILED",
        "CDP snapshot extraction returned an unexpected payload.",
      );
    }
    return {
      url: typeof value.url === "string" && value.url.length > 0 ? value.url : "about:blank",
      title: typeof value.title === "string" ? value.title : "",
      viewport: {
        width: Math.max(1, Number(value.viewport?.width) || 1280),
        height: Math.max(1, Number(value.viewport?.height) || 720),
      },
      ...(value.pageLanguage ? { pageLanguage: value.pageLanguage } : {}),
      elements: value.elements,
    };
  }

  async click(handleId: string, signal?: AbortSignal): Promise<void> {
    const point = this.interpretResult(
      await this.evaluateValue<HandleStatusResult>(this.clickExpression(handleId), signal),
    );
    if (
      typeof point.x !== "number" ||
      typeof point.y !== "number" ||
      !Number.isFinite(point.x) ||
      !Number.isFinite(point.y)
    ) {
      throw new NotInteractableError("CDP click target did not produce valid coordinates.");
    }
    const { x, y } = point;
    this.interpretResult(
      await this.evaluateValue<HandleStatusResult>(this.verifyPointExpression(handleId, x, y), signal),
    );
    await this.send(
      "Input.dispatchMouseEvent",
      { type: "mouseMoved", x, y },
      signal,
    );
    await this.send(
      "Input.dispatchMouseEvent",
      { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 },
      signal,
    );
    try {
      await this.send(
        "Input.dispatchMouseEvent",
        { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 },
        signal,
      );
    } catch (error) {
      await this.transport
        .send(
          "Input.dispatchMouseEvent",
          { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 },
          this.sessionId,
        )
        .catch(() => undefined);
      throw error;
    }
  }

  async typeText(
    handleId: string,
    text: string,
    clear: boolean,
    signal?: AbortSignal,
  ): Promise<void> {
    const result = this.interpretResult(
      await this.evaluateValue<HandleStatusResult>(this.typeExpression(handleId, clear), signal),
    );
    if (result.needsEndKey) {
      await this.dispatchEndKey(signal);
    }
    if (text.length > 0) {
      await this.send("Input.insertText", { text }, signal);
      return;
    }
    if (clear && result.mode === "selection") {
      await this.send(
        "Input.dispatchKeyEvent",
        {
          type: "rawKeyDown",
          key: "Backspace",
          code: "Backspace",
          windowsVirtualKeyCode: 8,
          nativeVirtualKeyCode: 8,
        },
        signal,
      );
      await this.send(
        "Input.dispatchKeyEvent",
        {
          type: "keyUp",
          key: "Backspace",
          code: "Backspace",
          windowsVirtualKeyCode: 8,
          nativeVirtualKeyCode: 8,
        },
        signal,
      );
    }
  }

  async selectNative(handleId: string, value: string, signal?: AbortSignal): Promise<void> {
    this.interpretResult(
      await this.evaluateValue<HandleStatusResult>(this.selectExpression(handleId, value), signal),
    );
  }

  async focus(handleId: string, signal?: AbortSignal): Promise<void> {
    this.interpretResult(
      await this.evaluateValue<HandleStatusResult>(this.focusExpression(handleId), signal),
    );
  }

  async scrollIntoView(handleId: string, signal?: AbortSignal): Promise<void> {
    this.interpretResult(
      await this.evaluateValue<HandleStatusResult>(this.scrollIntoViewExpression(handleId), signal),
    );
  }

  async scroll(
    direction: CdpScrollDirection,
    amount: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const info = await this.pageInfo(signal);
    const x = Math.max(1, Math.floor(info.viewport.width / 2));
    const y = Math.max(1, Math.floor(info.viewport.height / 2));
    const deltaX = direction === "right" ? amount : direction === "left" ? -amount : 0;
    const deltaY = direction === "down" ? amount : direction === "up" ? -amount : 0;
    await this.send(
      "Input.dispatchMouseEvent",
      { type: "mouseWheel", x, y, deltaX, deltaY },
      signal,
    );
  }

  async navigate(url: string, signal?: AbortSignal): Promise<void> {
    evaluateNavigation(this.navigationGuard, {
      url,
      kind: "navigate",
      currentUrl: this.lastKnownUrl,
    });
    if (!/^https?:\/\//.test(url)) {
      throw new AdapterError("NAVIGATION_FAILED", "Only http(s) URLs are supported.");
    }
    await this.ensurePageEnabled(signal);
    const loadWaiter = this.waitForLoad(signal);
    try {
      const result = await this.send<{ errorText?: string }>("Page.navigate", { url }, signal);
      if (typeof result.errorText === "string" && result.errorText.length > 0) {
        loadWaiter.cancel();
        throw new AdapterError("NAVIGATION_FAILED", `Navigation failed: ${result.errorText}`);
      }
      await loadWaiter.promise;
    } catch (error) {
      loadWaiter.cancel();
      throw error;
    }
  }

  async pageInfo(signal?: AbortSignal): Promise<CdpPageInfo> {
    const value = await this.evaluateValue<{
      url?: unknown;
      title?: unknown;
      width?: unknown;
      height?: unknown;
    }>(PAGE_INFO_EXPRESSION, signal);
    const url = typeof value?.url === "string" && value.url.length > 0 ? value.url : "about:blank";
    this.lastKnownUrl = url;
    return {
      url,
      title: typeof value?.title === "string" ? value.title : "",
      viewport: {
        width: Math.max(1, Number(value?.width) || 1280),
        height: Math.max(1, Number(value?.height) || 720),
      },
    };
  }

  async screenshot(
    options: CdpScreenshotOptions = {},
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const params: Record<string, unknown> = { format: "png", fromSurface: true };
    if (options.fullPage) {
      const metrics = await this.send<{
        cssContentSize?: { width?: number; height?: number };
      }>("Page.getLayoutMetrics", {}, signal);
      const size = metrics.cssContentSize;
      const width = Math.max(1, Math.ceil(Number(size?.width) || 1280));
      const height = Math.max(1, Math.ceil(Number(size?.height) || 720));
      params.captureBeyondViewport = true;
      params.clip = { x: 0, y: 0, width, height, scale: 1 };
    }
    const result = await this.send<{ data?: string }>("Page.captureScreenshot", params, signal);
    if (typeof result.data !== "string" || result.data.length === 0) {
      throw new AdapterError("SCREENSHOT_FAILED", "CDP screenshot returned no image data.");
    }
    return Buffer.from(result.data, "base64");
  }

  async close(): Promise<void> {
    this.navigationUnsubscribe?.();
    this.navigationUnsubscribe = null;
    await this.transport.close();
  }

  private send<T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.sendToSession(method, params, this.sessionId, signal);
  }

  private sendToSession<T = Record<string, unknown>>(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    return raceAbort(this.transport.send(method, params, sessionId), signal) as Promise<T>;
  }

  private async evaluateValue<T>(expression: string, signal?: AbortSignal): Promise<T> {
    const response = await this.send<RuntimeEvaluateResult>(
      "Runtime.evaluate",
      {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: false,
      },
      signal,
    );
    if (response.exceptionDetails) {
      throw new Error(this.describeException(response.exceptionDetails));
    }
    const remote = response.result;
    if (!remote) {
      return undefined as T;
    }
    if ("value" in remote) {
      return remote.value as T;
    }
    if (remote.type === "undefined") {
      return undefined as T;
    }
    return remote.description as T;
  }

  private describeException(details: RuntimeExceptionDetails): string {
    const exception = details.exception;
    if (exception) {
      if (typeof exception.description === "string" && exception.description.length > 0) {
        return exception.description;
      }
      if (typeof exception.value === "string" && exception.value.length > 0) {
        return exception.value;
      }
    }
    return details.text ?? "CDP Runtime.evaluate failed.";
  }

  private interpretResult<T extends HandleStatusResult>(result: T | undefined): T {
    const status = result?.status;
    if (status === "ok") {
      return result as T;
    }
    if (status === "stale") {
      throw new StaleElementError(result?.message);
    }
    if (status === "not_interactable") {
      throw new NotInteractableError(result?.message);
    }
    if (status === "not_select") {
      throw new NotSelectElementError(result?.message);
    }
    if (status === "invalid_option") {
      throw new InvalidOptionError(result?.message);
    }
    throw new AdapterError(
      "UNKNOWN",
      result?.message ?? `CDP page operation returned unexpected status ${String(status)}.`,
    );
  }

  private ensurePageEnabled(signal?: AbortSignal): Promise<void> {
    if (!this.pageEnabledPromise) {
      this.pageEnabledPromise = this.send("Page.enable").then(
        () => undefined,
        (error: unknown) => {
          this.pageEnabledPromise = null;
          throw error;
        },
      );
    }
    return raceAbort(this.pageEnabledPromise, signal);
  }

  private waitForLoad(signal?: AbortSignal): { promise: Promise<void>; cancel: () => void } {
    const { promise, resolve, reject } = createDeferred<void>();
    let settled = false;
    let unsubscribe: () => void = () => {};
    let timer: NodeJS.Timeout | undefined;
    const finish = (): boolean => {
      if (settled) {
        return false;
      }
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      if (signal) {
        signal.removeEventListener("abort", onAbort);
      }
      return true;
    };
    const onAbort = () => {
      if (!finish()) {
        return;
      }
      reject(new AdapterError("ABORTED", "Action aborted by voice barge-in."));
    };
    timer = setTimeout(() => {
      if (!finish()) {
        return;
      }
      reject(new AdapterError("TIMEOUT", "Timed out waiting for page load.", true));
    }, this.timeoutMs);
    unsubscribe = this.transport.onEvent((event) => {
      if (event.method !== "Page.loadEventFired") {
        return;
      }
      if (this.sessionId && event.sessionId && event.sessionId !== this.sessionId) {
        return;
      }
      if (!finish()) {
        return;
      }
      resolve();
    });
    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    }
    return {
      promise,
      cancel: () => {
        if (finish()) {
          resolve();
        }
      },
    };
  }

  private async dispatchEndKey(signal?: AbortSignal): Promise<void> {
    await this.send(
      "Input.dispatchKeyEvent",
      {
        type: "rawKeyDown",
        key: "End",
        code: "End",
        windowsVirtualKeyCode: 35,
        nativeVirtualKeyCode: 35,
      },
      signal,
    );
    await this.send(
      "Input.dispatchKeyEvent",
      {
        type: "keyUp",
        key: "End",
        code: "End",
        windowsVirtualKeyCode: 35,
        nativeVirtualKeyCode: 35,
      },
      signal,
    );
  }

  private clickExpression(handleId: string): string {
    return `(() => {
  const handles = globalThis.__vtbCdpHandles;
  const el = handles && handles.get(${JSON.stringify(handleId)});
  if (!el || !el.isConnected) {
    return { status: "stale", message: "Stale element reference: element is not attached to the document" };
  }
  const parentOrHost = (node) => {
    if (node.parentElement) return node.parentElement;
    const root = node.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const composedContains = (ancestor, node) => {
    let current = node;
    while (current) {
      if (current === ancestor) return true;
      current = parentOrHost(current);
    }
    return false;
  };
  const deepElementFromPoint = (px, py) => {
    let hit = document.elementFromPoint(px, py);
    while (hit && hit.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(px, py);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };
  let inertNode = el;
  let inert = false;
  while (inertNode) {
    if (inertNode.hasAttribute && inertNode.hasAttribute("inert")) {
      inert = true;
      break;
    }
    inertNode = parentOrHost(inertNode);
  }
  const disabled = el.disabled === true || el.getAttribute("aria-disabled") === "true" || inert;
  if (disabled) {
    return { status: "not_interactable", message: "Element is disabled or inert." };
  }
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
    return { status: "not_interactable", message: "Element is not visible." };
  }
  if (typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "center", inline: "center" });
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return { status: "not_interactable", message: "Element has no clickable area." };
  }
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
    return { status: "not_interactable", message: "Element is outside the viewport." };
  }
  const hit = deepElementFromPoint(x, y);
  if (!hit || !(hit === el || composedContains(el, hit) || composedContains(hit, el))) {
    return { status: "not_interactable", message: "Element is obscured at the click point." };
  }
  return { status: "ok", x: x, y: y };
})()`;
  }

  private verifyPointExpression(handleId: string, x: number, y: number): string {
    return `(() => {
  const handles = globalThis.__vtbCdpHandles;
  const el = handles && handles.get(${JSON.stringify(handleId)});
  if (!el || !el.isConnected) {
    return { status: "stale", message: "Stale element reference: element is not attached to the document" };
  }
  const deepElementFromPoint = (px, py) => {
    let hitNode = document.elementFromPoint(px, py);
    while (hitNode && hitNode.shadowRoot) {
      const inner = hitNode.shadowRoot.elementFromPoint(px, py);
      if (!inner || inner === hitNode) break;
      hitNode = inner;
    }
    return hitNode;
  };
  const hit = deepElementFromPoint(${JSON.stringify(x)}, ${JSON.stringify(y)});
  if (!hit || !(hit === el || el.contains(hit) || (el.getRootNode() instanceof ShadowRoot && el.getRootNode().contains(hit)))) {
    return { status: "not_interactable", message: "Element moved or is obscured at the click point." };
  }
  return { status: "ok" };
})()`;
  }

  private typeExpression(handleId: string, clear: boolean): string {
    return `(() => {
  const handles = globalThis.__vtbCdpHandles;
  const el = handles && handles.get(${JSON.stringify(handleId)});
  if (!el || !el.isConnected) {
    return { status: "stale", message: "Stale element reference: element is not attached to the document" };
  }
  const tag = el.tagName.toLowerCase();
  let editable = false;
  if (tag === "textarea") {
    editable = true;
  } else if (tag === "input") {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    editable = !["checkbox", "radio", "button", "submit", "reset", "file", "image", "range", "color", "hidden"].includes(type);
  } else if (el.isContentEditable === true) {
    editable = true;
  }
  if (!editable) {
    return { status: "not_interactable", message: "Target is not editable." };
  }
  const disabled = el.disabled === true || el.getAttribute("aria-disabled") === "true" || el.hasAttribute("readonly") || el.getAttribute("aria-readonly") === "true";
  if (disabled) {
    return { status: "not_interactable", message: "Element is disabled or read-only." };
  }
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
    return { status: "not_interactable", message: "Element is not visible." };
  }
  if (typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "center", inline: "center" });
  }
  if (typeof el.focus === "function") {
    el.focus();
  }
  const clear = ${clear ? "true" : "false"};
  if (clear) {
    if (tag === "input" || tag === "textarea") {
      try {
        if (typeof el.select === "function") {
          el.select();
          return { status: "ok", mode: "selection" };
        }
      } catch (error) {}
      try {
        el.value = "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return { status: "ok", mode: "value" };
      } catch (error) {}
      return { status: "not_interactable", message: "Unable to clear the target element." };
    }
    try {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
        return { status: "ok", mode: "selection" };
      }
    } catch (error) {}
    el.textContent = "";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return { status: "ok", mode: "value" };
  }
  if (tag === "input" || tag === "textarea") {
    try {
      const length = (el.value || "").length;
      if (typeof el.setSelectionRange === "function") {
        el.setSelectionRange(length, length);
        return { status: "ok", mode: "append" };
      }
    } catch (error) {}
    return { status: "ok", mode: "append", needsEndKey: true };
  }
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
      return { status: "ok", mode: "append" };
    }
  } catch (error) {}
  return { status: "ok", mode: "append", needsEndKey: true };
})()`;
  }

  private selectExpression(handleId: string, value: string): string {
    return `(() => {
  const handles = globalThis.__vtbCdpHandles;
  const el = handles && handles.get(${JSON.stringify(handleId)});
  if (!el || !el.isConnected) {
    return { status: "stale", message: "Stale element reference: element is not attached to the document" };
  }
  if (el.tagName.toLowerCase() !== "select") {
    return { status: "not_select", message: "Element is not a <select> element" };
  }
  const disabled = el.disabled === true || el.getAttribute("aria-disabled") === "true";
  if (disabled) {
    return { status: "not_interactable", message: "Element is disabled." };
  }
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
    return { status: "not_interactable", message: "Element is not visible." };
  }
  const collapse = (input) => (input || "").replace(/\\s+/g, " ").trim();
  const rawValue = ${JSON.stringify(value)};
  const target = collapse(rawValue).toLowerCase();
  if (target.length === 0) {
    return { status: "invalid_option", message: "Unknown option." };
  }
  const options = Array.from(el.options || []);
  let matches = options.filter((option) => collapse(option.value).toLowerCase() === target);
  if (matches.length === 0) {
    matches = options.filter((option) => {
      const text = collapse(option.textContent);
      const label = collapse(option.label);
      return text.toLowerCase() === target || label.toLowerCase() === target;
    });
  }
  if (matches.length === 0) {
    return { status: "invalid_option", message: "Unknown option " + JSON.stringify(rawValue) + "." };
  }
  if (matches.length > 1) {
    return { status: "invalid_option", message: "Multiple options match " + JSON.stringify(rawValue) + "." };
  }
  const option = matches[0];
  if (typeof el.focus === "function") {
    el.focus();
  }
  el.value = option.value;
  option.selected = true;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return { status: "ok" };
})()`;
  }

  private focusExpression(handleId: string): string {
    return `(() => {
  const handles = globalThis.__vtbCdpHandles;
  const el = handles && handles.get(${JSON.stringify(handleId)});
  if (!el || !el.isConnected) {
    return { status: "stale", message: "Stale element reference: element is not attached to the document" };
  }
  if (typeof el.focus === "function") {
    el.focus();
  }
  return { status: "ok" };
})()`;
  }

  private scrollIntoViewExpression(handleId: string): string {
    return `(() => {
  const handles = globalThis.__vtbCdpHandles;
  const el = handles && handles.get(${JSON.stringify(handleId)});
  if (!el || !el.isConnected) {
    return { status: "stale", message: "Stale element reference: element is not attached to the document" };
  }
  if (typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ block: "center", inline: "center" });
  }
  return { status: "ok" };
})()`;
  }
}

async function resolveWebSocketConstructor(): Promise<typeof WebSocket> {
  if (typeof globalThis.WebSocket === "function") {
    return globalThis.WebSocket;
  }
  try {
    // Node 22+ exposes WebSocket globally; older Node versions may only expose it on node:http.
    const nodeHttp: unknown = await import("node:http");
    if (nodeHttp && typeof nodeHttp === "object" && "WebSocket" in nodeHttp) {
      const candidate = nodeHttp.WebSocket;
      if (typeof candidate === "function") {
        return candidate as typeof WebSocket;
      }
    }
  } catch {
    // Fall through to the explicit runtime error.
  }
  throw new AdapterError(
    "NOT_CONNECTED",
    "A WebSocket implementation is required for CDP Direct on this Node.js runtime.",
  );
}

const PAGE_INFO_EXPRESSION =
  "(() => ({ url: location.href, title: document.title, width: window.innerWidth || 1280, height: window.innerHeight || 720 }))()";

export interface OpenCdpPageOptions {
  endpoint?: string;
  transport?: CdpTransport;
  timeoutMs?: number;
  closeTransport?: boolean;
}

export interface AttachedCdpPage {
  page: CdpPage;
  sessionId?: string;
  targetId?: string;
  close: () => Promise<void>;
}

export async function openCdpPage(options: OpenCdpPageOptions): Promise<AttachedCdpPage> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  let transport = options.transport;
  let ownsTransport = false;
  let pageLevel = false;

  if (!transport) {
    if (!options.endpoint) {
      throw new AdapterError(
        "NOT_CONNECTED",
        "CDP adapter requires an endpoint, transport, launcher, or injected page.",
      );
    }
    const resolved = await resolveCdpEndpoint(options.endpoint, timeoutMs);
    transport = await WebSocketCdpTransport.connect(resolved.url, timeoutMs);
    ownsTransport = true;
    pageLevel = resolved.pageLevel;
  }

  let browserLevel = false;
  if (!pageLevel) {
    try {
      await transport.send("Target.getTargets");
      browserLevel = true;
    } catch (error) {
      if (error instanceof AdapterError && error.code === "NOT_CONNECTED") {
        throw error;
      }
      browserLevel = false;
    }
  }

  let sessionId: string | undefined;
  let targetId: string | undefined;
  if (browserLevel) {
    try {
      const created = await transport.send("Target.createTarget", { url: "about:blank" });
      targetId = typeof created.targetId === "string" ? created.targetId : undefined;
      if (!targetId) {
        throw new AdapterError(
          "NOT_CONNECTED",
          "CDP Target.createTarget did not return a target id.",
        );
      }
      const attached = await transport.send("Target.attachToTarget", {
        targetId,
        flatten: true,
      });
      sessionId = typeof attached.sessionId === "string" ? attached.sessionId : undefined;
      if (!sessionId) {
        throw new AdapterError(
          "NOT_CONNECTED",
          "CDP Target.attachToTarget did not return a session id.",
        );
      }
    } catch (error) {
      if (targetId) {
        await transport.send("Target.closeTarget", { targetId }).catch(() => undefined);
      }
      if (ownsTransport) {
        await transport.close().catch(() => undefined);
      }
      throw error;
    }
  }

  const page = new CdpPage({ transport, sessionId, timeoutMs });
  const closeTransport = options.closeTransport ?? ownsTransport;
  let closed = false;
  const close = async () => {
    if (closed) {
      return;
    }
    closed = true;
    if (targetId) {
      try {
        await transport!.send("Target.closeTarget", { targetId });
      } catch {
        // The target or browser may already be gone.
      }
    }
    if (closeTransport || ownsTransport) {
      try {
        await transport!.close();
      } catch {
        // Closing a broken transport is best-effort.
      }
    }
  };
  return {
    page,
    close,
    ...(sessionId ? { sessionId } : {}),
    ...(targetId ? { targetId } : {}),
  };
}
