import {
  SCHEMA_VERSION,
  parseDOMSnapshot,
  type ActionErrorCode,
  type DOMSnapshot,
  type InteractiveElement,
} from "@talonlabs/protocol";
import {
  AdapterError,
  type AdapterAction,
  type AdapterActionResult,
  type AdapterCapabilities,
  type BrowserAdapter,
  type ConnectOptions,
  type ExecuteOptions,
  type SnapshotOptions,
} from "@talonlabs/adapter-spi";
import { CliAgentBrowserClient } from "./cli-client.js";
import type { AgentBrowserClient, AgentBrowserCommandResult } from "./client.js";
import {
  isAriaSelectFallbackFailure,
  isStaleAgentBrowserError,
  mapAdapterErrorToAction,
  mapAgentBrowserFailure,
  mapThrownError,
  throwIfAborted,
} from "./errors.js";
import {
  buildSnapshotFromAgentBrowser,
  parseSnapshotPayload,
  type ResolvedAgentTarget,
} from "./snapshot.js";

const AGENT_BROWSER_CAPABILITIES: AdapterCapabilities = {
  adapterId: "agent-browser",
  adapterVersion: "0.1.0",
  displayName: "Agent Browser Adapter",
  actions: ["click", "type", "select", "scroll", "navigate", "screenshot"],
  supportsAbort: true,
  supportsScreenshot: true,
  supportsMultipleTabs: true,
  supportsFrames: true,
  snapshotFormat: "vtb.dom.v1",
};

const SELECT_OPTION_ROLES: Record<string, true> = {
  option: true,
  menuitem: true,
  menuitemradio: true,
  menuitemcheckbox: true,
  treeitem: true,
};

const SELECT_ATTRIBUTE_KEYS = ["value", "data-value", "data-value-name", "aria-label"];

export interface AgentBrowserAdapterOptions {
  client?: AgentBrowserClient;
  binary?: string;
  actionTimeoutMs?: number;
  staleRetryCount?: number;
}

function normalizeOptionValue(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function optionMatches(element: InteractiveElement, value: string): boolean {
  const target = normalizeOptionValue(value).toLowerCase();
  if (target.length === 0) {
    return false;
  }
  const candidates = [element.accessibleName, element.text];
  for (const key of SELECT_ATTRIBUTE_KEYS) {
    const attribute = element.attributes[key];
    if (attribute) {
      candidates.push(attribute);
    }
  }
  return candidates.some((candidate) => normalizeOptionValue(candidate).toLowerCase() === target);
}

function sameAgentTargetIdentity(
  left: ResolvedAgentTarget,
  right: ResolvedAgentTarget,
): boolean {
  if (left.role !== right.role || left.accessibleName !== right.accessibleName) {
    return false;
  }
  return (left.stableKey ?? "") === (right.stableKey ?? "");
}

export class AgentBrowserAdapter implements BrowserAdapter {
  private connected = false;
  private sessionId: string | null = null;
  private snapshotSeq = 0;
  private lastSnapshotId: string | null = null;
  private lastElementCount = 0;
  private lastUrl = "about:blank";
  private lastTitle = "";
  private client: AgentBrowserClient | null;
  private readonly injectedClient: AgentBrowserClient | undefined;
  private readonly binary: string | undefined;
  private readonly actionTimeoutMs: number;
  private readonly staleRetryCount: number;
  private targets = new Map<string, ResolvedAgentTarget>();
  private ownsClient = false;

  constructor(options: AgentBrowserAdapterOptions = {}) {
    this.injectedClient = options.client;
    this.client = options.client ?? null;
    this.binary = options.binary;
    this.actionTimeoutMs = options.actionTimeoutMs ?? 15_000;
    this.staleRetryCount = options.staleRetryCount ?? 2;
  }

  async connect(options: ConnectOptions): Promise<void> {
    if (this.connected) {
      throw new AdapterError("ALREADY_CONNECTED", "Agent Browser adapter is already connected.");
    }
    if (!this.client) {
      this.client = new CliAgentBrowserClient({
        binary: this.binary,
        session: options.sessionId,
        endpoint: options.endpoint,
        headed: options.headless === false,
        timeoutMs: this.actionTimeoutMs,
      });
      this.ownsClient = true;
    }
    this.connected = true;
    this.sessionId = options.sessionId;
    if (this.ownsClient) {
      const opened = await this.run(["open", "about:blank"]);
      if (!opened.success) {
        this.connected = false;
        this.sessionId = null;
        throw mapAgentBrowserFailure(opened, "NOT_CONNECTED");
      }
    }
  }

  async disconnect(): Promise<void> {
    if (this.client && this.ownsClient) {
      try {
        await this.client.close?.();
      } catch {
        // Session shutdown is best-effort after the adapter is marked disconnected.
      }
    }
    this.connected = false;
    this.sessionId = null;
    this.targets.clear();
    if (this.ownsClient) {
      this.client = this.injectedClient ?? null;
      this.ownsClient = false;
    }
  }

  getCapabilities(): AdapterCapabilities {
    return { ...AGENT_BROWSER_CAPABILITIES, actions: [...AGENT_BROWSER_CAPABILITIES.actions] };
  }

  async captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
    this.assertConnected();
    try {
      const result = await this.run(["snapshot", "-i"]);
      if (!result.success) {
        throw mapAgentBrowserFailure(result, "SNAPSHOT_FAILED");
      }
      this.snapshotSeq += 1;
      const snapshotId = `snap_ab_${this.snapshotSeq}`;
      const built = buildSnapshotFromAgentBrowser({
        sessionId: options.sessionId,
        snapshotId,
        data: parseSnapshotPayload(result.data),
        includeHidden: options.includeHidden ?? false,
      });
      this.targets = built.targets;
      this.lastSnapshotId = snapshotId;
      this.lastElementCount = built.snapshot.elements.length;
      this.lastUrl = built.snapshot.url;
      this.lastTitle = built.snapshot.title;
      return parseDOMSnapshot(built.snapshot);
    } catch (error) {
      if (error instanceof AdapterError) {
        throw error;
      }
      throw mapThrownError(error, "SNAPSHOT_FAILED");
    }
  }

  async executeAction(action: AdapterAction, options: ExecuteOptions): Promise<AdapterActionResult> {
    this.assertConnected();
    const started = Date.now();
    throwIfAborted(options.signal);

    try {
      const screenshot = await this.apply(action, options);
      await this.refreshPostAction(options.signal);
      return this.result({
        options,
        success: true,
        errorCode: "NONE",
        errorMessage: null,
        aborted: false,
        executeMs: Date.now() - started,
        screenshot,
      });
    } catch (error) {
      const mapped = mapThrownError(error);
      if (mapped.code === "ABORTED") {
        throw mapped;
      }
      return this.result({
        options,
        success: false,
        errorCode: mapAdapterErrorToAction(mapped.code),
        errorMessage: mapped.message,
        aborted: false,
        executeMs: Date.now() - started,
      });
    }
  }

  private async apply(
    action: AdapterAction,
    options: ExecuteOptions,
  ): Promise<AdapterActionResult["screenshot"] | undefined> {
    switch (action.type) {
      case "click": {
        await this.withResolvedTarget(action.fingerprint, options, async (target) => {
          await this.runOrThrow(["click", `@${target.ref}`], options.signal);
        });
        return undefined;
      }
      case "type": {
        const command = action.clear === false ? "type" : "fill";
        await this.withResolvedTarget(action.fingerprint, options, async (target) => {
          await this.runOrThrow([command, `@${target.ref}`, action.text], options.signal);
        });
        return undefined;
      }
      case "select": {
        await this.withResolvedTarget(action.fingerprint, options, async (target) => {
          const result = await this.run(
            ["select", `@${target.ref}`, action.value],
            options.signal,
          );
          if (result.success) {
            return;
          }
          if (
            target.tagName !== "select" &&
            isAriaSelectFallbackFailure(result, target.role)
          ) {
            await this.selectAriaOption(target, action.value, options);
            return;
          }
          throw mapAgentBrowserFailure(result, "INVALID_ACTION");
        });
        return undefined;
      }
      case "scroll": {
        if (action.fingerprint) {
          await this.withResolvedTarget(action.fingerprint, options, async (target) => {
            await this.runOrThrow(["scrollintoview", `@${target.ref}`], options.signal);
          });
          return undefined;
        }
        const amount = String(action.amount ?? 200);
        await this.runOrThrow(["scroll", action.direction, amount], options.signal);
        return undefined;
      }
      case "navigate": {
        if (!/^https?:\/\//.test(action.url)) {
          throw new AdapterError("NAVIGATION_FAILED", "Only http(s) URLs are supported.");
        }
        await this.runOrThrow(["open", action.url], options.signal, "NAVIGATION_FAILED");
        this.targets.clear();
        this.lastUrl = action.url;
        return undefined;
      }
      case "screenshot": {
        const result = await this.run(["screenshot"], options.signal);
        if (!result.success) {
          throw mapAgentBrowserFailure(result, "SCREENSHOT_FAILED");
        }
        return screenshotFromResult(result);
      }
      default: {
        const exhaustive: never = action;
        throw new AdapterError(
          "ACTION_UNSUPPORTED",
          `Unsupported action ${(exhaustive as AdapterAction).type}`,
        );
      }
    }
  }

  private async selectAriaOption(
    target: ResolvedAgentTarget,
    value: string,
    options: ExecuteOptions,
  ): Promise<void> {
    await this.runOrThrow(["click", `@${target.ref}`], options.signal);
    const snapshot = await this.captureSnapshot({ sessionId: options.sessionId });
    const matches = snapshot.elements.filter(
      (element) =>
        element.visible &&
        element.enabled &&
        SELECT_OPTION_ROLES[element.role] === true &&
        optionMatches(element, value),
    );
    if (matches.length !== 1) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        matches.length === 0
          ? `No ARIA option matches "${value}" for combobox ${target.fingerprint}.`
          : `Multiple ARIA options match "${value}" for combobox ${target.fingerprint}; failing closed.`,
      );
    }
    const option = matches[0]!;
    const optionTarget = this.targets.get(option.fingerprint);
    if (!optionTarget) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Matched ARIA option "${value}" could not be resolved to a clickable target.`,
      );
    }
    await this.runOrThrow(["click", `@${optionTarget.ref}`], options.signal);
  }

  private async withResolvedTarget(
    fingerprint: string,
    options: ExecuteOptions,
    run: (target: ResolvedAgentTarget) => Promise<void>,
  ): Promise<void> {
    let original: ResolvedAgentTarget | undefined;
    let current: ResolvedAgentTarget | undefined;
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.staleRetryCount; attempt += 1) {
      throwIfAborted(options.signal);
      try {
        const target = current ?? (await this.resolveTarget(fingerprint, options));
        if (!original) {
          original = target;
        } else if (!sameAgentTargetIdentity(original, target)) {
          throw new AdapterError(
            "ELEMENT_NOT_FOUND",
            `Stale target ${fingerprint} resolved to a different element; failing closed.`,
          );
        }
        current = target;
        await run(target);
        return;
      } catch (error) {
        lastError = error;
        const mapped = error instanceof AdapterError ? error : mapThrownError(error);
        if (mapped.code === "ABORTED") {
          throw mapped;
        }
        if (
          attempt < this.staleRetryCount &&
          original &&
          isStaleAgentBrowserError(mapped)
        ) {
          current = await this.relocateTarget(original, options);
          continue;
        }
        throw mapped;
      }
    }
    throw lastError;
  }

  private async resolveTarget(
    fingerprint: string,
    options: ExecuteOptions,
  ): Promise<ResolvedAgentTarget> {
    const cached = this.targets.get(fingerprint);
    if (cached) {
      this.assertTargetInteractable(cached);
      return cached;
    }
    await this.captureSnapshot({ sessionId: options.sessionId });
    const resolved = this.targets.get(fingerprint);
    if (!resolved) {
      throw new AdapterError("ELEMENT_NOT_FOUND", `No element with fingerprint ${fingerprint}.`);
    }
    this.assertTargetInteractable(resolved);
    return resolved;
  }

  private async relocateTarget(
    original: ResolvedAgentTarget,
    options: ExecuteOptions,
  ): Promise<ResolvedAgentTarget> {
    throwIfAborted(options.signal);
    await this.captureSnapshot({ sessionId: options.sessionId });
    throwIfAborted(options.signal);
    const stableMatches = original.stableKey
      ? [...this.targets.values()].filter(
          (target) => target.stableKey === original.stableKey,
        )
      : [];
    if (stableMatches.length > 1) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Ambiguous stale target ${original.fingerprint}; failing closed.`,
      );
    }
    let candidate = this.targets.get(original.fingerprint);
    if (!candidate && original.stableKey) {
      candidate = stableMatches[0];
    }
    if (!candidate) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Stale target ${original.fingerprint} could not be re-located.`,
      );
    }
    if (!sameAgentTargetIdentity(original, candidate)) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Stale target ${original.fingerprint} resolved to a different element; failing closed.`,
      );
    }
    this.assertTargetInteractable(candidate);
    return candidate;
  }

  private assertTargetInteractable(target: ResolvedAgentTarget): void {
    if (!target.visible || !target.enabled) {
      throw new AdapterError(
        "ELEMENT_NOT_INTERACTABLE",
        `Element ${target.fingerprint} is not interactable.`,
      );
    }
  }

  private async refreshPostAction(signal?: AbortSignal): Promise<void> {
    try {
      const urlResult = await this.run(["get", "url"], signal);
      const titleResult = await this.run(["get", "title"], signal);
      const url = readField(urlResult.data, "url");
      const title = readField(titleResult.data, "title");
      if (url) {
        this.lastUrl = url;
      }
      if (title !== null) {
        this.lastTitle = title;
      }
    } catch (error) {
      if (error instanceof AdapterError && error.code === "ABORTED") {
        throw error;
      }
    }
  }

  private async runOrThrow(
    args: string[],
    signal?: AbortSignal,
    fallback: AdapterError["code"] = "UNKNOWN",
  ): Promise<AgentBrowserCommandResult> {
    const result = await this.run(args, signal);
    if (!result.success) {
      throw mapAgentBrowserFailure(result, fallback);
    }
    return result;
  }

  private async run(args: string[], signal?: AbortSignal): Promise<AgentBrowserCommandResult> {
    throwIfAborted(signal);
    const client = this.requireClient();
    try {
      return await client.run(args, {
        signal,
        session: this.sessionId ?? undefined,
        timeoutMs: this.actionTimeoutMs,
      });
    } catch (error) {
      throw mapThrownError(error);
    }
  }

  private result(input: {
    options: ExecuteOptions;
    success: boolean;
    errorCode: ActionErrorCode;
    errorMessage: string | null;
    aborted: boolean;
    executeMs: number;
    screenshot?: AdapterActionResult["screenshot"];
  }): AdapterActionResult {
    const result: AdapterActionResult = {
      schemaVersion: SCHEMA_VERSION,
      actionId: input.options.actionId,
      sessionId: input.options.sessionId,
      intentId: input.options.intentId,
      success: input.success,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
      aborted: input.aborted,
      postAction: {
        url: this.lastUrl || "about:blank",
        title: this.lastTitle,
        snapshotId: this.lastSnapshotId,
        interactiveElementCount: this.lastElementCount,
      },
      latency: {
        captureMs: 0,
        matchMs: 0,
        executeMs: input.executeMs,
        feedbackMs: 0,
        totalMs: input.executeMs,
      },
    };
    if (input.screenshot) {
      result.screenshot = input.screenshot;
    }
    return result;
  }

  private assertConnected(): void {
    if (!this.connected || this.sessionId === null) {
      throw new AdapterError("NOT_CONNECTED", "Agent Browser adapter is not connected.");
    }
  }

  private requireClient(): AgentBrowserClient {
    if (!this.client) {
      throw new AdapterError("NOT_CONNECTED", "Agent Browser adapter has no active session client.");
    }
    return this.client;
  }
}

function screenshotFromResult(result: AgentBrowserCommandResult): AdapterActionResult["screenshot"] {
  const data = result.data && typeof result.data === "object" ? (result.data as Record<string, unknown>) : {};
  const base64 = typeof data.base64 === "string" ? data.base64 : "";
  if (base64.length === 0) {
    throw new AdapterError("SCREENSHOT_FAILED", "agent-browser screenshot did not return image data.");
  }
  return {
    mimeType: "image/png",
    base64,
    width: typeof data.width === "number" && data.width > 0 ? data.width : 1,
    height: typeof data.height === "number" && data.height > 0 ? data.height : 1,
  };
}

function readField(data: unknown, field: string): string | null {
  if (typeof data === "string") {
    return data;
  }
  if (data && typeof data === "object" && field in data) {
    const value = (data as Record<string, unknown>)[field];
    return typeof value === "string" ? value : null;
  }
  return null;
}
