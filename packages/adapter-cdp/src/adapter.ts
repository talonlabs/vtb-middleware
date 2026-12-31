import {
  SCHEMA_VERSION,
  parseDOMSnapshot,
  type ActionErrorCode,
  type DOMSnapshot,
  type InteractiveElement,
} from "@talonlabs/protocol";
import {
  AdapterError,
  evaluateNavigation,
  type AdapterAction,
  type AdapterActionResult,
  type AdapterCapabilities,
  type BrowserAdapter,
  type ConnectOptions,
  type ExecuteOptions,
  type NavigationGuard,
  type SnapshotOptions,
} from "@talonlabs/adapter-spi";
import { openCdpPage, type AttachedCdpPage } from "./cdp-client.js";
import {
  errorMessage,
  isNotSelectElementError,
  isStaleCdpError,
  mapAdapterErrorToAction,
  mapCdpError,
  raceAbort,
  throwIfAborted,
} from "./errors.js";
import { launchLocalChrome } from "./launcher.js";
import type { CdpTransport } from "./page.js";
import { pngSize, toBase64 } from "./png.js";
import {
  buildSnapshot,
  type ExtractedCdpPage,
  type ResolvedCdpTarget,
} from "./snapshot.js";
import type { CdpPageLike } from "./page.js";

const CDP_CAPABILITIES: AdapterCapabilities = {
  adapterId: "cdp-direct",
  adapterVersion: "0.3.0",
  displayName: "CDP Direct Browser Adapter",
  actions: ["click", "type", "select", "scroll", "navigate", "screenshot"],
  supportsAbort: true,
  supportsScreenshot: true,
  supportsMultipleTabs: false,
  supportsFrames: false,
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

export interface CdpLauncherResult {
  page?: CdpPageLike;
  transport?: CdpTransport;
  endpoint?: string;
  close?: () => Promise<void>;
}

export type CdpLauncher = (
  options: ConnectOptions & { actionTimeoutMs: number; executable?: string },
) => Promise<CdpLauncherResult>;

export interface CdpBrowserAdapterOptions {
  page?: CdpPageLike;
  transport?: CdpTransport;
  launch?: CdpLauncher;
  executable?: string;
  actionTimeoutMs?: number;
  /**
   * How long to wait for a locally launched Chrome to expose its DevTools endpoint.
   * Cold Chrome startup on shared or loaded machines can exceed the action timeout.
   */
  launchTimeoutMs?: number;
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

function sameTargetIdentity(left: ResolvedCdpTarget, right: ResolvedCdpTarget): boolean {
  if (left.role !== right.role || left.accessibleName !== right.accessibleName) {
    return false;
  }
  const leftStable = left.stableKey ?? "";
  const rightStable = right.stableKey ?? "";
  if (leftStable !== rightStable) {
    return false;
  }
  if (leftStable.length === 0 && left.selector !== right.selector) {
    return false;
  }
  return true;
}

export class CdpBrowserAdapter implements BrowserAdapter {
  private connected = false;
  private sessionId: string | null = null;
  private snapshotSeq = 0;
  private lastSnapshotId: string | null = null;
  private lastElementCount = 0;
  private lastUrl = "about:blank";
  private lastTitle = "";
  private page: CdpPageLike | null;
  private readonly injectedPage: CdpPageLike | undefined;
  private readonly injectedTransport: CdpTransport | undefined;
  private readonly launch: CdpLauncher | undefined;
  private readonly executable: string | undefined;
  private readonly actionTimeoutMs: number;
  private readonly launchTimeoutMs: number;
  private readonly staleRetryCount: number;
  private closeHook: (() => Promise<void>) | undefined;
  private closePageOnDisconnect = false;
  private targets = new Map<string, ResolvedCdpTarget>();
  private navigationGuard: NavigationGuard | null = null;

  constructor(options: CdpBrowserAdapterOptions = {}) {
    this.injectedPage = options.page;
    this.injectedTransport = options.transport;
    this.launch = options.launch;
    this.executable = options.executable;
    this.page = options.page ?? null;
    this.actionTimeoutMs = options.actionTimeoutMs ?? 10_000;
    this.launchTimeoutMs = options.launchTimeoutMs ?? Math.max(this.actionTimeoutMs, 30_000);
    this.staleRetryCount = options.staleRetryCount ?? 2;
  }

  async connect(options: ConnectOptions): Promise<void> {
    if (this.connected) {
      throw new AdapterError("ALREADY_CONNECTED", "CDP adapter is already connected.");
    }
    if (!this.page) {
      await this.attachPage(options);
    }
    if (!this.page) {
      throw new AdapterError(
        "NOT_CONNECTED",
        "CDP adapter requires an endpoint, launcher, or injected page.",
      );
    }
    this.connected = true;
    this.sessionId = options.sessionId;
    await this.applyNavigationGuard();
  }

  async setNavigationGuard(guard: NavigationGuard | null): Promise<void> {
    this.navigationGuard = guard;
    if (this.connected) {
      await this.applyNavigationGuard();
    }
  }

  private async applyNavigationGuard(): Promise<void> {
    const page = this.page;
    if (page?.installNavigationGuard) {
      await page.installNavigationGuard(this.navigationGuard);
    }
  }

  private assertNavigationAllowed(
    url: string,
    kind: "navigate" | "redirect" | "popup" | "link",
    currentUrl?: string,
  ): void {
    evaluateNavigation(this.navigationGuard, { url, kind, currentUrl });
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.sessionId = null;
    this.targets.clear();
    const closeHook = this.closeHook;
    this.closeHook = undefined;
    if (closeHook) {
      try {
        await closeHook();
      } catch {
        // Shutdown is best-effort after the adapter is marked disconnected.
      }
    }
    const page = this.page;
    const closePage = this.closePageOnDisconnect;
    this.closePageOnDisconnect = false;
    this.page = this.injectedPage ?? null;
    if (closePage && page?.close) {
      try {
        await page.close();
      } catch {
        // Closing an already-closed CDP page is best-effort.
      }
    }
  }

  getCapabilities(): AdapterCapabilities {
    return { ...CDP_CAPABILITIES, actions: [...CDP_CAPABILITIES.actions] };
  }

  async captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
    this.assertConnected();
    const page = this.requirePage();
    try {
      const extracted = await page.extractInteractiveElements({
        includeHidden: options.includeHidden ?? false,
      });
      this.snapshotSeq += 1;
      const snapshotId = `snap_cdp_${this.snapshotSeq}`;
      const built = buildSnapshot({
        sessionId: options.sessionId,
        snapshotId,
        page: normalizeExtractedPage(extracted),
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
      throw mapCdpError(error, "SNAPSHOT_FAILED");
    }
  }

  async executeAction(
    action: AdapterAction,
    options: ExecuteOptions,
  ): Promise<AdapterActionResult> {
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
      const mapped = error instanceof AdapterError ? error : mapCdpError(error);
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
    const page = this.requirePage();
    const signal = options.signal;
    switch (action.type) {
      case "click": {
        await this.withTarget(action.fingerprint, options, async (target) => {
          const ready = await this.expandIfCollapsed(target, options);
          // page.click already scrolls the handle into view before activating.
          await page.click(ready.handleId, signal);
        });
        return undefined;
      }
      case "type": {
        await this.withTarget(action.fingerprint, options, async (target) => {
          await page.typeText(target.handleId, action.text, action.clear !== false, signal);
        });
        return undefined;
      }
      case "select": {
        await this.withTarget(action.fingerprint, options, async (target) => {
          try {
            await page.selectNative(target.handleId, action.value, signal);
          } catch (error) {
            const mapped = error instanceof AdapterError ? error : mapCdpError(error);
            if (
              mapped.code !== "ELEMENT_NOT_INTERACTABLE" ||
              !isNotSelectElementError(error) ||
              (target.role !== "combobox" && target.role !== "listbox")
            ) {
              throw error;
            }
            await this.selectAriaOption(target, action.value, options);
          }
        });
        return undefined;
      }
      case "scroll": {
        if (action.fingerprint) {
          await this.withTarget(action.fingerprint, options, async (target) => {
            await page.scrollIntoView(target.handleId, signal);
          });
          return undefined;
        }
        const amount = action.amount ?? 200;
        await page.scroll(action.direction, amount, signal);
        return undefined;
      }
      case "navigate": {
        this.assertNavigationAllowed(action.url, "navigate", this.lastUrl);
        if (!/^https?:\/\//.test(action.url)) {
          throw new AdapterError("NAVIGATION_FAILED", "Only http(s) URLs are supported.");
        }
        try {
          await page.navigate(action.url, signal);
        } catch (error) {
          if (error instanceof AdapterError) {
            throw error;
          }
          throw mapCdpError(error, "NAVIGATION_FAILED");
        }
        this.targets.clear();
        this.lastUrl = action.url;
        return undefined;
      }
      case "screenshot": {
        try {
          const bytes = await page.screenshot(
            { fullPage: action.fullPage ?? false },
            signal,
          );
          const size = pngSize(bytes);
          return {
            mimeType: "image/png",
            base64: toBase64(bytes),
            width: size.width,
            height: size.height,
          };
        } catch (error) {
          if (error instanceof AdapterError) {
            throw error;
          }
          throw mapCdpError(error, "SCREENSHOT_FAILED");
        }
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
    target: ResolvedCdpTarget,
    value: string,
    options: ExecuteOptions,
  ): Promise<void> {
    const page = this.requirePage();
    await page.click(target.handleId, options.signal);
    let matches: InteractiveElement[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const snapshot = await raceAbort(
        this.captureSnapshot({ sessionId: options.sessionId }),
        options.signal,
      );
      matches = snapshot.elements.filter(
        (element) =>
          element.visible &&
          element.enabled &&
          SELECT_OPTION_ROLES[element.role] === true &&
          optionMatches(element, value),
      );
      if (matches.length === 1) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    if (matches.length !== 1) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        matches.length === 0
          ? `No ARIA option matches "${value}" for combobox ${target.fingerprint}.`
          : `Multiple ARIA options match "${value}" for combobox ${target.fingerprint}; failing closed.`,
      );
    }
    const option = matches[0]!;
    if (!this.targets.has(option.fingerprint)) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Matched ARIA option "${value}" could not be resolved to a clickable target.`,
      );
    }
    await this.withTarget(option.fingerprint, options, async (optionTarget) => {
      await page.click(optionTarget.handleId, options.signal);
    });
  }

  private async withTarget(
    fingerprint: string,
    options: ExecuteOptions,
    run: (target: ResolvedCdpTarget) => Promise<void>,
  ): Promise<void> {
    let original: ResolvedCdpTarget | undefined;
    let current: ResolvedCdpTarget | undefined;
    for (let attempt = 0; attempt <= this.staleRetryCount; attempt += 1) {
      throwIfAborted(options.signal);
      try {
        const target = current ?? (await this.resolveTarget(fingerprint, options));
        if (!original) {
          original = target;
        } else if (!sameTargetIdentity(original, target)) {
          throw new AdapterError(
            "ELEMENT_NOT_FOUND",
            `Stale target ${fingerprint} resolved to a different element; failing closed.`,
          );
        }
        current = target;
        await raceAbort(run(target), options.signal);
        return;
      } catch (error) {
        const mapped = error instanceof AdapterError ? error : mapCdpError(error);
        if (mapped.code === "ABORTED") {
          throw mapped;
        }
        if (attempt < this.staleRetryCount && original && isStaleCdpError(mapped)) {
          current = await this.relocateTarget(fingerprint, original, options);
          continue;
        }
        throw mapped;
      }
    }
  }

  private async resolveTarget(
    fingerprint: string,
    options: ExecuteOptions,
  ): Promise<ResolvedCdpTarget> {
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
    fingerprint: string,
    original: ResolvedCdpTarget,
    options: ExecuteOptions,
  ): Promise<ResolvedCdpTarget> {
    throwIfAborted(options.signal);
    const sessionId = this.sessionId;
    if (!sessionId) {
      throw new AdapterError("NOT_CONNECTED", "CDP adapter is not connected.");
    }
    await raceAbort(this.captureSnapshot({ sessionId }), options.signal);
    const stableMatches = original.stableKey
      ? [...this.targets.values()].filter((target) => target.stableKey === original.stableKey)
      : [];
    if (stableMatches.length > 1) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Ambiguous stale target ${fingerprint}; failing closed.`,
      );
    }
    let candidate = this.targets.get(fingerprint);
    if (!candidate && original.stableKey) {
      candidate = stableMatches[0];
    }
    if (!candidate) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Stale target ${fingerprint} could not be re-located.`,
      );
    }
    if (!sameTargetIdentity(original, candidate)) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Stale target ${fingerprint} resolved to a different element; failing closed.`,
      );
    }
    this.assertTargetInteractable(candidate);
    return candidate;
  }

  private async expandIfCollapsed(
    target: ResolvedCdpTarget,
    options: ExecuteOptions,
  ): Promise<ResolvedCdpTarget> {
    if (!target.collapsed) {
      return target;
    }
    const page = this.requirePage();
    const disclosure = target.disclosureSelector
      ? [...this.targets.values()].find((candidate) => candidate.selector === target.disclosureSelector)
      : undefined;
    if (disclosure) {
      await page.click(disclosure.handleId, options.signal);
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await raceAbort(this.captureSnapshot({ sessionId: options.sessionId }), options.signal);
      const relocated = [...this.targets.values()].find(
        (candidate) =>
          candidate.visible &&
          (candidate.selector === target.selector ||
            (candidate.accessibleName === target.accessibleName && candidate.role === target.role)),
      );
      if (relocated) {
        return relocated;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new AdapterError(
      "ELEMENT_NOT_INTERACTABLE",
      `Collapsed element ${target.fingerprint} did not become interactable.`,
    );
  }

  private assertTargetInteractable(target: ResolvedCdpTarget): void {
    if (!target.enabled || (!target.visible && !target.collapsed)) {
      throw new AdapterError(
        "ELEMENT_NOT_INTERACTABLE",
        `Element ${target.fingerprint} is not interactable.`,
      );
    }
  }

  private async refreshPostAction(signal?: AbortSignal): Promise<void> {
    try {
      const info = await this.requirePage().pageInfo(signal);
      if (info.url) {
        this.lastUrl = info.url;
      }
      this.lastTitle = info.title;
    } catch (error) {
      const mapped = error instanceof AdapterError ? error : mapCdpError(error);
      if (mapped.code === "ABORTED") {
        throw mapped;
      }
    }
  }

  private async attachPage(options: ConnectOptions): Promise<void> {
    if (this.launch) {
      let launched: CdpLauncherResult;
      try {
        launched = await this.launch({
          ...options,
          actionTimeoutMs: this.actionTimeoutMs,
          ...(this.executable ? { executable: this.executable } : {}),
        });
      } catch (error) {
        if (error instanceof AdapterError) {
          throw error;
        }
        throw new AdapterError(
          "NOT_CONNECTED",
          `Unable to launch CDP browser: ${errorMessage(error)}`,
        );
      }
      if (launched.page) {
        this.page = launched.page;
        this.closeHook = launched.close;
        return;
      }
      let opened: AttachedCdpPage;
      try {
        opened = await openCdpPage({
          ...(launched.transport ? { transport: launched.transport } : {}),
          ...(launched.endpoint ? { endpoint: launched.endpoint } : {}),
          timeoutMs: this.actionTimeoutMs,
          closeTransport: true,
        });
      } catch (error) {
        await launched.close?.().catch(() => undefined);
        throw error;
      }
      this.page = opened.page;
      this.closePageOnDisconnect = true;
      this.closeHook = async () => {
        await opened.close();
        await launched.close?.();
      };
      return;
    }
    if (options.endpoint) {
      const opened = await openCdpPage({
        endpoint: options.endpoint,
        timeoutMs: this.actionTimeoutMs,
        closeTransport: true,
      });
      this.page = opened.page;
      this.closePageOnDisconnect = true;
      this.closeHook = opened.close;
      return;
    }
    if (this.injectedTransport) {
      const opened = await openCdpPage({
        transport: this.injectedTransport,
        timeoutMs: this.actionTimeoutMs,
        closeTransport: false,
      });
      this.page = opened.page;
      this.closeHook = opened.close;
      return;
    }
    await this.launchDefaultChrome(options);
  }

  private async launchDefaultChrome(options: ConnectOptions): Promise<void> {
    try {
      const launched = await launchLocalChrome({
        ...(this.executable ? { executable: this.executable } : {}),
        headless: options.headless !== false,
        timeoutMs: this.launchTimeoutMs,
      });
      let opened: AttachedCdpPage;
      try {
        opened = await openCdpPage({
          endpoint: launched.endpoint,
          timeoutMs: this.actionTimeoutMs,
          closeTransport: true,
        });
      } catch (error) {
        await launched.close();
        throw error;
      }
      this.page = opened.page;
      this.closePageOnDisconnect = true;
      this.closeHook = async () => {
        await opened.close();
        await launched.close();
      };
    } catch (error) {
      if (error instanceof AdapterError) {
        throw error;
      }
      throw new AdapterError(
        "NOT_CONNECTED",
        `Unable to connect to CDP: ${errorMessage(error)}`,
      );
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
      throw new AdapterError("NOT_CONNECTED", "CDP adapter is not connected.");
    }
  }

  private requirePage(): CdpPageLike {
    if (!this.page) {
      throw new AdapterError("NOT_CONNECTED", "CDP adapter has no active page.");
    }
    return this.page;
  }
}

function normalizeExtractedPage(extracted: ExtractedCdpPage): ExtractedCdpPage {
  return {
    url: extracted.url || "about:blank",
    title: extracted.title ?? "",
    viewport: {
      width: Math.max(1, extracted.viewport?.width ?? 1280),
      height: Math.max(1, extracted.viewport?.height ?? 720),
    },
    ...(extracted.pageLanguage ? { pageLanguage: extracted.pageLanguage } : {}),
    elements: extracted.elements ?? [],
  };
}
