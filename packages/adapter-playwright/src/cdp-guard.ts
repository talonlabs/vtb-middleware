import { evaluateNavigation, type NavigationGuard } from "@talonlabs/adapter-spi";
import type { PlaywrightContextLike, PlaywrightPageLike } from "./page.js";

const AUTO_ATTACH = {
  autoAttach: true,
  waitForDebuggerOnStart: true,
  flatten: true,
  filter: [
    { type: "page", exclude: false },
    { type: "iframe", exclude: false },
  ],
};

const FETCH_PATTERNS = { patterns: [{ urlPattern: "*", requestStage: "Request" }] };

interface PendingCdpCall {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
}

interface CdpSocketMessage {
  id?: number;
  method?: string;
  sessionId?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message?: string };
}

interface TargetInfo {
  targetId?: unknown;
  type?: unknown;
  url?: unknown;
  openerId?: unknown;
  browserContextId?: unknown;
}

export interface ChromiumNavigationGuardHandle {
  close(): Promise<void>;
}

export async function resolveCdpWebSocketUrl(endpoint: string): Promise<string> {
  if (endpoint.startsWith("ws://") || endpoint.startsWith("wss://")) {
    return endpoint;
  }
  const versionUrl = `${endpoint.replace(/\/$/, "")}/json/version`;
  const response = await fetch(versionUrl);
  if (!response.ok) {
    throw new Error(`CDP version endpoint returned ${response.status}.`);
  }
  const payload = (await response.json()) as { webSocketDebuggerUrl?: unknown };
  if (typeof payload.webSocketDebuggerUrl !== "string" || payload.webSocketDebuggerUrl.length === 0) {
    throw new Error("CDP version endpoint did not return webSocketDebuggerUrl.");
  }
  return payload.webSocketDebuggerUrl;
}

export async function waitForCdpEndpoint(httpEndpoint: string, timeoutMs = 5_000): Promise<string> {
  const started = Date.now();
  let lastError: unknown;
  while (Date.now() - started < timeoutMs) {
    try {
      return await resolveCdpWebSocketUrl(httpEndpoint);
    } catch (error) {
      lastError = error;
      await delay(50);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Timed out waiting for the Chromium CDP endpoint.");
}

export function contextSupportsCdp(context: PlaywrightContextLike | undefined): boolean {
  return typeof context?.newCDPSession === "function" || typeof context?.browser === "function";
}

export async function installChromiumNavigationGuard(options: {
  page: PlaywrightPageLike;
  context: PlaywrightContextLike | undefined;
  guard: NavigationGuard;
  cdpEndpoint?: string;
}): Promise<ChromiumNavigationGuardHandle | null> {
  const { page, context, guard, cdpEndpoint } = options;
  if (!cdpEndpoint) {
    return null;
  }
  return await installBrowserCdpGuard(cdpEndpoint, guard, () => page.url(), context);
}

async function installBrowserCdpGuard(
  endpoint: string,
  guard: NavigationGuard,
  currentUrl: () => string,
  context: PlaywrightContextLike | undefined,
): Promise<ChromiumNavigationGuardHandle> {
  const wsUrl = await resolveCdpWebSocketUrl(endpoint);
  const client = await RawCdpClient.connect(wsUrl);
  const attached = new Map<string, string>();
  const sessionsByTarget = new Map<string, string>();
  const popupSessions = new Set<string>();
  const readySessions = new Set<string>();
  const attachLocks = new Map<string, Promise<void>>();
  let browserContextId: string | undefined;

  const browser = context?.browser?.();
  const browserSession = browser?.newBrowserCDPSession ? await browser.newBrowserCDPSession() : null;

  const unsubscribe = client.onEvent((message) => {
    void handleRawCdpEvent({
      client,
      guard,
      currentUrl,
      attached,
      sessionsByTarget,
      popupSessions,
      readySessions,
      attachLocks,
      browserContextId: () => browserContextId,
      message,
    }).catch(() => undefined);
  });

  // Browser-level flatten is required: Chrome rejects flatten:false here, and
  // Playwright's CDPSession.send() cannot address child sessionIds. This
  // companion connection can, so Fetch.enable finishes before resume.
  if (browserSession) {
    try {
      await browserSession.send("Target.setDiscoverTargets", { discover: true });
    } catch {
      // Discovery is optional when the companion connection is active.
    }
  }
  await client.send("Target.setDiscoverTargets", { discover: true });
  await enableBrowserAutoAttach(client);

  const targets = await client.send("Target.getTargets");
  const infos = Array.isArray(targets.targetInfos) ? targets.targetInfos : [];
  const current = currentUrl();
  for (const info of infos) {
    if (!info || typeof info !== "object") {
      continue;
    }
    const target = info as TargetInfo;
    if (typeof target.targetId !== "string" || (target.type !== "page" && target.type !== "iframe")) {
      continue;
    }
    if (typeof target.url === "string" && (target.url === current || current === "about:blank")) {
      if (typeof target.browserContextId === "string") {
        browserContextId = target.browserContextId;
      }
    }
  }

  await waitFor(() => sessionsByTarget.size > 0, 1_000);
  for (const info of infos) {
    if (!info || typeof info !== "object") {
      continue;
    }
    const target = info as TargetInfo;
    if (typeof target.targetId !== "string" || (target.type !== "page" && target.type !== "iframe")) {
      continue;
    }
    if (browserContextId && typeof target.browserContextId === "string" && target.browserContextId !== browserContextId) {
      continue;
    }
    if (sessionsByTarget.has(target.targetId)) {
      continue;
    }
    try {
      const attachedTarget = await client.send("Target.attachToTarget", {
        targetId: target.targetId,
        flatten: true,
      });
      const sessionId = typeof attachedTarget.sessionId === "string" ? attachedTarget.sessionId : "";
      if (!sessionId) {
        continue;
      }
      await attachSession({
        client,
        attached,
        sessionsByTarget,
        popupSessions,
        readySessions,
        attachLocks,
        sessionId,
        targetId: target.targetId,
        openerId: typeof target.openerId === "string" ? target.openerId : "",
        waiting: false,
      });
    } catch {
      // Auto-attach may already own this target.
    }
  }

  return {
    async close() {
      unsubscribe();
      try {
        await client.send("Target.setAutoAttach", {
          autoAttach: false,
          waitForDebuggerOnStart: false,
          flatten: true,
        });
      } catch {
        // The browser may already be closed.
      }
      await client.close();
      if (browserSession) {
        try {
          await browserSession.detach();
        } catch {
          // Detaching a closed browser session is best-effort.
        }
      }
    },
  };
}

async function handleRawCdpEvent(options: {
  client: RawCdpClient;
  guard: NavigationGuard;
  currentUrl: () => string;
  attached: Map<string, string>;
  sessionsByTarget: Map<string, string>;
  popupSessions: Set<string>;
  readySessions: Set<string>;
  attachLocks: Map<string, Promise<void>>;
  browserContextId: () => string | undefined;
  message: CdpSocketMessage;
}): Promise<void> {
  const { client, guard, currentUrl, attached, popupSessions, readySessions, message } = options;
  if (message.method === "Target.attachedToTarget") {
    const params = message.params ?? {};
    const sessionId = typeof params.sessionId === "string" ? params.sessionId : "";
    const waiting = params.waitingForDebugger === true;
    const info =
      params.targetInfo && typeof params.targetInfo === "object" ? (params.targetInfo as TargetInfo) : {};
    const targetId = typeof info.targetId === "string" ? info.targetId : "";
    const type = typeof info.type === "string" ? info.type : "page";
    const openerId = typeof info.openerId === "string" ? info.openerId : "";
    const contextId = typeof info.browserContextId === "string" ? info.browserContextId : "";
    const expectedContext = options.browserContextId();
    if (expectedContext && contextId && contextId !== expectedContext) {
      if (waiting && sessionId) {
        try {
          await client.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
        } catch {
          // Foreign contexts are resumed so they are not left paused.
        }
      }
      return;
    }
    if (sessionId && (type === "page" || type === "iframe")) {
      await attachSession({
        client,
        attached,
        sessionsByTarget: options.sessionsByTarget,
        popupSessions,
        readySessions,
        attachLocks: options.attachLocks,
        sessionId,
        targetId,
        openerId,
        waiting,
      });
      return;
    }
    if (waiting && sessionId) {
      try {
        await client.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
      } catch {
        // Non-page targets still need to resume.
      }
    }
    return;
  }

  if (message.method !== "Fetch.requestPaused") {
    return;
  }
  const params = message.params ?? {};
  const requestId = typeof params.requestId === "string" ? params.requestId : "";
  const request = params.request && typeof params.request === "object" ? (params.request as { url?: unknown }) : {};
  const url = typeof request.url === "string" ? request.url : "";
  const resourceType = typeof params.resourceType === "string" ? params.resourceType : "";
  const sessionId = message.sessionId;
  if (!requestId) {
    return;
  }
  if (sessionId && !readySessions.has(sessionId)) {
    await waitFor(() => readySessions.has(sessionId), 1_000);
  }
  try {
    if (isDocumentNavigation(resourceType, url) && url) {
      evaluateNavigation(guard, {
        url,
        kind: typeof params.redirectedRequestId === "string" ? "redirect" : "navigate",
        currentUrl: currentUrl(),
      });
    }
    await client.send("Fetch.continueRequest", { requestId }, sessionId);
  } catch {
    try {
      await client.send(
        "Fetch.failRequest",
        { requestId, errorReason: "BlockedByClient" },
        sessionId,
      );
    } catch {
      // The paused request may already have been resolved.
    }
    const targetId = sessionId && popupSessions.has(sessionId) ? attached.get(sessionId) : undefined;
    if (targetId) {
      try {
        await client.send("Target.closeTarget", { targetId });
      } catch {
        // Closing a blocked popup is best-effort.
      }
    }
  }
}

async function attachSession(options: {
  client: RawCdpClient;
  attached: Map<string, string>;
  sessionsByTarget: Map<string, string>;
  popupSessions: Set<string>;
  readySessions: Set<string>;
  attachLocks: Map<string, Promise<void>>;
  sessionId: string;
  targetId: string;
  openerId: string;
  waiting: boolean;
}): Promise<void> {
  const previous = options.attachLocks.get(options.sessionId) ?? Promise.resolve();
  const next = previous.then(() => attachSessionLocked(options));
  options.attachLocks.set(
    options.sessionId,
    next.catch(() => undefined),
  );
  await next;
}

async function attachSessionLocked(options: {
  client: RawCdpClient;
  attached: Map<string, string>;
  sessionsByTarget: Map<string, string>;
  popupSessions: Set<string>;
  readySessions: Set<string>;
  sessionId: string;
  targetId: string;
  openerId: string;
  waiting: boolean;
}): Promise<void> {
  const { client, sessionId, targetId, openerId, waiting } = options;
  if (targetId) {
    options.attached.set(sessionId, targetId);
    const existing = options.sessionsByTarget.get(targetId);
    if (existing && existing !== sessionId) {
      if (waiting) {
        try {
          await client.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
        } catch {
          // The duplicate session may already have been resumed.
        }
      }
      return;
    }
    options.sessionsByTarget.set(targetId, sessionId);
  }
  if (openerId || waiting) {
    options.popupSessions.add(sessionId);
  }
  let fetchEnabled = false;
  try {
    await client.send("Fetch.enable", FETCH_PATTERNS, sessionId);
    fetchEnabled = true;
    options.readySessions.add(sessionId);
    try {
      await enableSessionAutoAttach(client, sessionId);
    } catch {
      // Nested auto-attach is unavailable on some targets.
    }
  } finally {
    // Resume only after Fetch.enable succeeds so a popup cannot navigate first.
    if (waiting && fetchEnabled) {
      try {
        await client.send("Runtime.runIfWaitingForDebugger", {}, sessionId);
      } catch {
        // The target may already have been closed.
      }
    }
  }
}

function isDocumentNavigation(resourceType: string, url: string): boolean {
  if (resourceType === "Document") {
    return true;
  }
  if (resourceType.length > 0) {
    return false;
  }
  return url === "about:blank" || url.startsWith("http://") || url.startsWith("https://");
}

async function enableBrowserAutoAttach(client: RawCdpClient): Promise<void> {
  try {
    await client.send("Target.setAutoAttach", AUTO_ATTACH);
  } catch {
    await client.send("Target.setAutoAttach", {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    });
  }
}

async function enableSessionAutoAttach(client: RawCdpClient, sessionId: string): Promise<void> {
  try {
    await client.send("Target.setAutoAttach", AUTO_ATTACH, sessionId);
  } catch {
    await client.send(
      "Target.setAutoAttach",
      { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
      sessionId,
    );
  }
}

class RawCdpClient {
  private readonly pending = new Map<number, PendingCdpCall>();
  private readonly listeners = new Set<(message: CdpSocketMessage) => void>();
  private nextId = 1;
  private closed = false;

  private constructor(private readonly socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      this.handleMessage(event.data);
    });
    socket.addEventListener("close", () => {
      this.closed = true;
      for (const pending of this.pending.values()) {
        pending.reject(new Error("CDP transport closed."));
      }
      this.pending.clear();
    });
  }

  static async connect(url: string): Promise<RawCdpClient> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error(`Failed to connect to CDP at ${url}.`));
      };
      const cleanup = () => {
        socket.removeEventListener("open", onOpen);
        socket.removeEventListener("error", onError);
      };
      socket.addEventListener("open", onOpen, { once: true });
      socket.addEventListener("error", onError, { once: true });
    });
    return new RawCdpClient(socket);
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error("CDP transport is closed."));
    }
    const id = this.nextId;
    this.nextId += 1;
    const payload: Record<string, unknown> = { id, method, params };
    if (sessionId) {
      payload.sessionId = sessionId;
    }
    this.socket.send(JSON.stringify(payload));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  onEvent(listener: (message: CdpSocketMessage) => void): () => void {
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
      // Closing an already-broken socket is best-effort.
    }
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
    const message = parsed as CdpSocketMessage;
    if (typeof message.id === "number") {
      const pending = this.pending.get(message.id);
      if (!pending) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(new Error(message.error.message ?? "CDP command failed."));
        return;
      }
      pending.resolve(message.result ?? {});
      return;
    }
    for (const listener of this.listeners) {
      listener(message);
    }
  }
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await delay(10);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
