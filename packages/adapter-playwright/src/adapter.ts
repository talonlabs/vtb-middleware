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
import {
  errorMessage,
  isDetachedError,
  isNotSelectElementError,
  mapAdapterErrorToAction,
  mapPlaywrightError,
  raceAbort,
  throwIfAborted,
} from "./errors.js";
import {
  contextSupportsCdp,
  installChromiumNavigationGuard,
  type ChromiumNavigationGuardHandle,
} from "./cdp-guard.js";
import { launchOwnedChromium } from "./owned-chromium.js";
import type {
  PlaywrightContextLike,
  PlaywrightLauncher,
  PlaywrightPageLike,
  PlaywrightRouteLike,
} from "./page.js";
import { pngSize, toBase64 } from "./png.js";
import {
  EXTRACT_INTERACTIVE_ELEMENTS,
  buildSnapshot,
  type ExtractedPage,
  type ResolvedTarget,
} from "./snapshot.js";

const PLAYWRIGHT_CAPABILITIES: AdapterCapabilities = {
  adapterId: "playwright",
  adapterVersion: "0.3.1",
  displayName: "Playwright Browser Adapter",
  actions: ["click", "type", "select", "scroll", "navigate", "screenshot"],
  supportsAbort: true,
  supportsScreenshot: true,
  supportsMultipleTabs: true,
  supportsFrames: true,
  snapshotFormat: "vtb.dom.v1",
};

const DEFAULT_VIEWPORT = { width: 1280, height: 720 };

const SELECT_OPTION_ROLES: Record<string, true> = {
  option: true,
  menuitem: true,
  menuitemradio: true,
  menuitemcheckbox: true,
  treeitem: true,
};

const SELECT_ATTRIBUTE_KEYS = ["value", "data-value", "data-value-name", "aria-label"];

export interface PlaywrightBrowserAdapterOptions {
  page?: PlaywrightPageLike;
  context?: PlaywrightContextLike;
  launch?: PlaywrightLauncher;
  cdpEndpoint?: string;
  actionTimeoutMs?: number;
  detachedRetryCount?: number;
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

function sameTargetIdentity(left: ResolvedTarget, right: ResolvedTarget): boolean {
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

export class PlaywrightBrowserAdapter implements BrowserAdapter {
  private connected = false;
  private sessionId: string | null = null;
  private snapshotSeq = 0;
  private lastSnapshotId: string | null = null;
  private lastElementCount = 0;
  private page: PlaywrightPageLike | null;
  private readonly injectedPage: PlaywrightPageLike | undefined;
  private readonly injectedContext: PlaywrightContextLike | undefined;
  private readonly launch: PlaywrightLauncher | undefined;
  private readonly actionTimeoutMs: number;
  private readonly detachedRetryCount: number;
  private closeHook: (() => Promise<void>) | undefined;
  private targets = new Map<string, ResolvedTarget>();
  private navigationGuard: NavigationGuard | null = null;
  private popupListener: ((popup: PlaywrightPageLike) => void) | null = null;
  private pageListener: ((page: PlaywrightPageLike) => void) | null = null;
  private cdpEndpoint: string | undefined;
  private readonly configuredCdpEndpoint: string | undefined;
  private chromiumGuard: ChromiumNavigationGuardHandle | null = null;
  private inFlight: Promise<unknown> | null = null;
  private closed = false;

  constructor(options: PlaywrightBrowserAdapterOptions = {}) {
    this.injectedPage = options.page;
    this.injectedContext = options.context;
    this.launch = options.launch;
    this.configuredCdpEndpoint = options.cdpEndpoint;
    this.page = options.page ?? null;
    this.actionTimeoutMs = options.actionTimeoutMs ?? 5_000;
    this.detachedRetryCount = options.detachedRetryCount ?? 2;
  }

  async connect(options: ConnectOptions): Promise<void> {
    if (this.connected) {
      throw new AdapterError("ALREADY_CONNECTED", "Playwright adapter is already connected.");
    }
    if (!this.page) {
      await this.attachPage(options);
    }
    if (!this.page) {
      throw new AdapterError(
        "NOT_CONNECTED",
        "Playwright adapter requires an injected Page, BrowserContext, or launch factory.",
      );
    }
    this.closed = false;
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
    if (!page) {
      return;
    }
    if (page.unroute) {
      try {
        await page.unroute("**/*");
      } catch {
        // No previous route handler.
      }
    }
    if (this.popupListener && page.off) {
      page.off("popup", this.popupListener);
      this.popupListener = null;
    }
    const context = page.context?.() ?? this.injectedContext;
    if (context?.unroute) {
      try {
        await context.unroute("**/*");
      } catch {
        // No previous context route handler.
      }
    }
    if (this.pageListener && context?.off) {
      context.off("page", this.pageListener);
      this.pageListener = null;
    }
    if (this.chromiumGuard) {
      await this.chromiumGuard.close();
      this.chromiumGuard = null;
    }
    if (!this.navigationGuard) {
      return;
    }
    const chromiumInstalled = await this.installChromiumGuard(page, context);
    if (!chromiumInstalled) {
      const chromium = contextSupportsCdp(context);
      const routeHandler = async (route: PlaywrightRouteLike) => {
        if (chromium) {
          await this.failClosedChromiumRoute(route);
          return;
        }
        await this.handlePlaywrightRoute(route, page.url());
      };
      // Non-Chromium engines still see redirect hops through Playwright routing.
      // Never prefetch or replay a request: that duplicates mutating hops and
      // opens a check-then-replay race.
      if (context?.route) {
        await context.route("**/*", routeHandler);
      } else if (page.route) {
        await page.route("**/*", routeHandler);
      }
    }
    if (page.on) {
      this.popupListener = (popup) => {
        void this.enforcePopup(popup, page.url()).catch(() => undefined);
      };
      page.on("popup", this.popupListener);
    }
    if (context?.on) {
      this.pageListener = (opened) => {
        if (opened !== page) {
          void this.enforcePopup(opened, page.url()).catch(() => undefined);
        }
      };
      context.on("page", this.pageListener);
    }
  }

  private async installChromiumGuard(
    page: PlaywrightPageLike,
    context: PlaywrightContextLike | undefined,
  ): Promise<boolean> {
    if (!this.navigationGuard) {
      return false;
    }
    const endpoint = this.cdpEndpoint ?? this.configuredCdpEndpoint;
    if (!endpoint && contextSupportsCdp(context)) {
      throw new AdapterError(
        "NAVIGATION_FAILED",
        "Injected Chromium pages require cdpEndpoint when a navigation guard is installed. Let PlaywrightBrowserAdapter launch Chromium itself, or pass the browser DevTools WebSocket endpoint.",
      );
    }
    if (!endpoint) {
      return false;
    }
    const handle = await installChromiumNavigationGuard({
      page,
      context,
      guard: this.navigationGuard,
      cdpEndpoint: endpoint,
    });
    if (!handle) {
      return false;
    }
    this.chromiumGuard = handle;
    return true;
  }

  private async failClosedChromiumRoute(route: PlaywrightRouteLike): Promise<void> {
    const request = route.request();
    const isNavigation =
      request.isNavigationRequest?.() === true || request.resourceType?.() === "document";
    if (!isNavigation) {
      await route.continue();
      return;
    }
    await route.abort("blockedbyclient");
  }

  private async handlePlaywrightRoute(route: PlaywrightRouteLike, currentUrl: string): Promise<void> {
    const request = route.request();
    const isNavigation =
      request.isNavigationRequest?.() === true || request.resourceType?.() === "document";
    if (!isNavigation) {
      await route.continue();
      return;
    }
    try {
      evaluateNavigation(this.navigationGuard, {
        url: request.url(),
        kind: "redirect",
        currentUrl,
      });
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  }

  private async enforcePopup(popup: PlaywrightPageLike, currentUrl: string): Promise<void> {
    const url = popup.url() || "about:blank";
    try {
      evaluateNavigation(this.navigationGuard, {
        url,
        kind: "popup",
        currentUrl,
      });
    } catch {
      try {
        await popup.close?.();
      } catch {
        // Closing a blocked popup is best-effort.
      }
    }
  }

  private async closeDisallowedPages(): Promise<void> {
    const page = this.page;
    if (!page || !this.navigationGuard) {
      return;
    }
    const context = page.context?.() ?? this.injectedContext;
    const pages = context?.pages() ?? [];
    for (const opened of pages) {
      if (opened === page) {
        continue;
      }
      await this.enforcePopup(opened, page.url());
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
    this.closed = true;
    this.connected = false;
    this.sessionId = null;
    this.targets.clear();
    const pending = this.inFlight;
    void pending?.catch(() => undefined);
    if (this.chromiumGuard) {
      await this.chromiumGuard.close();
      this.chromiumGuard = null;
    }
    if (this.closeHook) {
      await this.closeHook();
      this.closeHook = undefined;
      this.page = this.injectedPage ?? null;
    } else if (this.page?.close && !this.injectedPage) {
      try {
        await this.page.close();
      } catch {
        // The page may already be closed.
      }
    }
    if (pending) {
      await pending.catch(() => undefined);
    }
    this.inFlight = null;
    this.cdpEndpoint = undefined;
    this.closed = false;
  }

  getCapabilities(): AdapterCapabilities {
    return { ...PLAYWRIGHT_CAPABILITIES, actions: [...PLAYWRIGHT_CAPABILITIES.actions] };
  }

  async captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
    this.assertConnected();
    const page = this.requirePage();
    try {
      const extracted = await this.extract(page, options.includeHidden ?? false);
      this.snapshotSeq += 1;
      const snapshotId = `snap_pw_${this.snapshotSeq}`;
      const built = buildSnapshot({
        sessionId: options.sessionId,
        snapshotId,
        page: extracted,
      });
      this.targets = built.targets;
      this.lastSnapshotId = snapshotId;
      this.lastElementCount = built.snapshot.elements.length;
      return parseDOMSnapshot(built.snapshot);
    } catch (error) {
      if (error instanceof AdapterError) {
        throw error;
      }
      throw mapPlaywrightError(error, "SNAPSHOT_FAILED");
    }
  }

  async executeAction(action: AdapterAction, options: ExecuteOptions): Promise<AdapterActionResult> {
    this.assertConnected();
    const started = Date.now();
    throwIfAborted(options.signal);

    const running = this.apply(action, options);
    void running.catch(() => undefined);
    this.inFlight = running;
    try {
      const screenshot = await running;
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
      const mapped = mapPlaywrightError(error);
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
    } finally {
      if (this.inFlight === running) {
        this.inFlight = null;
      }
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
        await this.withTarget(action.fingerprint, signal, async (target) => {
          const ready = await this.expandIfCollapsed(target);
          // Playwright's click scrolls the target into view before activating.
          await clickLocator(page.locator(ready.selector), this.actionTimeoutMs);
        });
        await this.closeDisallowedPages();
        return undefined;
      }
      case "type": {
        await this.withTarget(action.fingerprint, signal, async (target) => {
          const locator = page.locator(target.selector);
          if (action.clear === false) {
            if (locator.type) {
              await settle(locator.type(action.text, { timeout: this.actionTimeoutMs }));
            } else if (locator.pressSequentially) {
              await settle(locator.pressSequentially(action.text, { timeout: this.actionTimeoutMs }));
            } else {
              await settle(locator.fill(action.text, { timeout: this.actionTimeoutMs }));
            }
          } else {
            try {
              await clickLocator(locator, this.actionTimeoutMs);
              await settle(locator.fill(action.text, { timeout: this.actionTimeoutMs }));
              await this.ensureTypedValue(page, locator, target.selector, action.text);
            } catch (error) {
              await clickLocator(locator, this.actionTimeoutMs);
              await locator.fill("", { timeout: this.actionTimeoutMs }).catch(() => undefined);
              if (locator.pressSequentially) {
                await settle(locator.pressSequentially(action.text, { timeout: this.actionTimeoutMs }));
              } else if (locator.type) {
                await settle(locator.type(action.text, { timeout: this.actionTimeoutMs }));
              } else {
                await locator.fill(action.text, { timeout: this.actionTimeoutMs }).catch(async () => {
                  throw error;
                });
              }
              await this.ensureTypedValue(page, locator, target.selector, action.text);
            }
          }
        });
        return undefined;
      }
      case "select": {
        await this.withTarget(action.fingerprint, signal, async (target) => {
          const locator = page.locator(target.selector);
          try {
            await locator.selectOption(action.value, { timeout: this.actionTimeoutMs });
          } catch (error) {
            if (
              !isNotSelectElementError(error) ||
              (target.role !== "combobox" && target.role !== "listbox")
            ) {
              throw error;
            }
            await this.selectAriaOption(page, target, action.value, options);
            return;
          }
        });
        return undefined;
      }
      case "scroll": {
        if (action.fingerprint) {
          await this.withTarget(action.fingerprint, signal, async (target) => {
            const locator = page.locator(target.selector);
            if (locator.scrollIntoViewIfNeeded) {
              await locator.scrollIntoViewIfNeeded({ timeout: this.actionTimeoutMs });
            }
          });
          return undefined;
        }
        const amount = action.amount ?? 200;
        const deltaX = action.direction === "right" ? amount : action.direction === "left" ? -amount : 0;
        const deltaY = action.direction === "down" ? amount : action.direction === "up" ? -amount : 0;
        await raceAbort(page.mouse.wheel(deltaX, deltaY), signal);
        return undefined;
      }
      case "navigate": {
        this.assertNavigationAllowed(action.url, "navigate", page.url());
        if (!/^https?:\/\//.test(action.url)) {
          throw new AdapterError("NAVIGATION_FAILED", "Only http(s) URLs are supported.");
        }
        try {
          await raceAbort(page.goto(action.url, { timeout: this.actionTimeoutMs }), signal);
        } catch (error) {
          if (error instanceof AdapterError) {
            throw error;
          }
          throw new AdapterError("NAVIGATION_FAILED", errorMessage(error) || "Navigation failed.");
        }
        this.targets.clear();
        await this.closeDisallowedPages();
        return undefined;
      }
      case "screenshot": {
        try {
          const bytes = await raceAbort(
            page.screenshot({ fullPage: action.fullPage ?? false, type: "png" }),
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
          throw new AdapterError("SCREENSHOT_FAILED", errorMessage(error) || "Screenshot failed.");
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

  private async ensureTypedValue(
    page: PlaywrightPageLike,
    locator: ReturnType<PlaywrightPageLike["locator"]>,
    selector: string,
    expected: string,
  ): Promise<void> {
    let current: unknown;
    try {
      current = await page.evaluate((targetSelector) => {
        const root = globalThis as unknown as {
          document?: {
            querySelector(selector: string): {
              isContentEditable?: boolean;
              innerText?: string;
              textContent?: string | null;
              value?: string;
            } | null;
          };
        };
        const element = root.document?.querySelector(targetSelector);
        if (!element) {
          return null;
        }
        if (element.isContentEditable) {
          return (element.innerText || element.textContent || "").trim();
        }
        return typeof element.value === "string" ? element.value : null;
      }, selector);
    } catch {
      return;
    }
    if (current === null) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Typed target ${selector} was not found after fill.`,
      );
    }
    if (typeof current !== "string" || current === expected) {
      return;
    }
    await locator.click({ timeout: this.actionTimeoutMs });
    await locator.fill("", { timeout: this.actionTimeoutMs }).catch(() => undefined);
    if (locator.pressSequentially) {
      await locator.pressSequentially(expected, { timeout: this.actionTimeoutMs });
      return;
    }
    if (locator.type) {
      await locator.type(expected, { timeout: this.actionTimeoutMs });
    }
  }

  private async selectAriaOption(
    page: PlaywrightPageLike,
    target: ResolvedTarget,
    value: string,
    options: ExecuteOptions,
  ): Promise<void> {
    await clickLocator(page.locator(target.selector), this.actionTimeoutMs);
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
    const optionTarget = this.targets.get(option.fingerprint);
    if (!optionTarget) {
      throw new AdapterError(
        "ELEMENT_NOT_FOUND",
        `Matched ARIA option "${value}" could not be resolved to a clickable target.`,
      );
    }
    await clickLocator(page.locator(optionTarget.selector), this.actionTimeoutMs);
  }

  private async withTarget(
    fingerprint: string,
    signal: AbortSignal | undefined,
    run: (target: ResolvedTarget) => Promise<void>,
  ): Promise<void> {
    let original: ResolvedTarget | undefined;
    let current: ResolvedTarget | undefined;
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.detachedRetryCount; attempt += 1) {
      throwIfAborted(signal);
      try {
        const target = current ?? (await this.resolveTarget(fingerprint));
        if (!original) {
          original = target;
        } else if (!sameTargetIdentity(original, target)) {
          throw new AdapterError(
            "ELEMENT_NOT_FOUND",
            `Stale target ${fingerprint} resolved to a different element; failing closed.`,
          );
        }
        current = target;
        await raceAbort(run(target), signal);
        return;
      } catch (error) {
        lastError = error;
        if (error instanceof AdapterError) {
          throw error;
        }
        if (isDetachedError(error) && attempt < this.detachedRetryCount && original) {
          current = await this.relocateTarget(fingerprint, original, signal);
          continue;
        }
        throw error;
      }
    }
    throw lastError;
  }

  private async resolveTarget(fingerprint: string): Promise<ResolvedTarget> {
    const cached = this.targets.get(fingerprint);
    if (cached) {
      await this.assertTargetInteractable(cached);
      return cached;
    }
    if (this.sessionId) {
      await this.captureSnapshot({ sessionId: this.sessionId });
    }
    const resolved = this.targets.get(fingerprint);
    if (!resolved) {
      throw new AdapterError("ELEMENT_NOT_FOUND", `No element with fingerprint ${fingerprint}.`);
    }
    await this.assertTargetInteractable(resolved);
    return resolved;
  }

  private async relocateTarget(
    fingerprint: string,
    original: ResolvedTarget,
    signal: AbortSignal | undefined,
  ): Promise<ResolvedTarget> {
    throwIfAborted(signal);
    const sessionId = this.sessionId;
    if (!sessionId) {
      throw new AdapterError("NOT_CONNECTED", "Playwright adapter is not connected.");
    }
    await raceAbort(this.captureSnapshot({ sessionId }), signal);
    const stableMatches = original.stableKey
      ? [...this.targets.values()].filter(
          (target) => target.stableKey === original.stableKey,
        )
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
    await this.assertTargetInteractable(candidate);
    return candidate;
  }

  private async expandIfCollapsed(target: ResolvedTarget): Promise<ResolvedTarget> {
    if (!target.collapsed) {
      return target;
    }
    const page = this.requirePage();
    if (target.disclosureSelector) {
      await clickLocator(page.locator(target.disclosureSelector), this.actionTimeoutMs);
    }
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const visible = await page.locator(target.selector).isVisible().catch(() => false);
      if (visible) {
        return { ...target, visible: true, collapsed: false };
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    if (this.sessionId) {
      await this.captureSnapshot({ sessionId: this.sessionId });
      const relocated = [...this.targets.values()].find(
        (candidate) =>
          candidate.visible &&
          (candidate.selector === target.selector ||
            (candidate.accessibleName === target.accessibleName && candidate.role === target.role)),
      );
      if (relocated) {
        return relocated;
      }
    }
    throw new AdapterError(
      "ELEMENT_NOT_INTERACTABLE",
      `Collapsed element ${target.fingerprint} did not become interactable.`,
    );
  }

  private async assertTargetInteractable(target: ResolvedTarget): Promise<void> {
    if (!target.enabled || (!target.visible && !target.collapsed)) {
      throw new AdapterError(
        "ELEMENT_NOT_INTERACTABLE",
        `Element ${target.fingerprint} is not interactable.`,
      );
    }
    if (target.collapsed) {
      return;
    }
    const page = this.requirePage();
    const locator = page.locator(target.selector);
    const visible = await locator.isVisible().catch(() => true);
    const enabled = await locator.isEnabled().catch(() => true);
    if (!visible || !enabled) {
      throw new AdapterError(
        "ELEMENT_NOT_INTERACTABLE",
        `Element ${target.fingerprint} is not interactable.`,
      );
    }
  }

  private async extract(page: PlaywrightPageLike, includeHidden: boolean): Promise<ExtractedPage> {
    const extracted = await page.evaluate(EXTRACT_INTERACTIVE_ELEMENTS, { includeHidden });
    const viewport = page.viewportSize() ?? extracted.viewport ?? DEFAULT_VIEWPORT;
    return {
      url: extracted.url || page.url() || "about:blank",
      title: extracted.title || (await page.title()),
      viewport,
      pageLanguage: extracted.pageLanguage,
      elements: extracted.elements ?? [],
    };
  }

  private async attachPage(options: ConnectOptions): Promise<void> {
    if (this.injectedContext) {
      this.page = this.injectedContext.pages()[0] ?? (await this.injectedContext.newPage());
      return;
    }
    if (this.launch) {
      const launched = await this.launch(options);
      this.page = launched.page;
      this.closeHook = launched.close;
      return;
    }
    await this.tryLaunchPlaywright(options);
  }

  private async tryLaunchPlaywright(options: ConnectOptions): Promise<void> {
    try {
      // Optional peer dependency: a static import would fail when Playwright is not installed.
      const playwrightSpecifier = "playwright";
      const playwright = (await import(playwrightSpecifier)) as {
        chromium: {
          executablePath?: () => string;
          connectOverCDP?: (endpoint: string) => Promise<{
            contexts: () => Array<PlaywrightContextLike>;
            newContext?: () => Promise<PlaywrightContextLike>;
            close: () => Promise<void>;
          }>;
        };
      };
      if (options.endpoint && playwright.chromium.connectOverCDP) {
        const browser = await playwright.chromium.connectOverCDP(options.endpoint);
        const context = browser.contexts()[0];
        this.page = context?.pages()[0] ?? (context ? await context.newPage() : null);
        this.cdpEndpoint = options.endpoint;
        this.closeHook = async () => {
          await browser.close();
        };
        return;
      }
      if (!playwright.chromium.executablePath || !playwright.chromium.connectOverCDP) {
        throw new AdapterError(
          "NOT_CONNECTED",
          "Playwright Chromium launch requires executablePath and connectOverCDP.",
        );
      }
      const owned = await launchOwnedChromium({
        executablePath: playwright.chromium.executablePath(),
        headless: options.headless ?? true,
      });
      try {
        const browser = await playwright.chromium.connectOverCDP(owned.wsEndpoint);
        const context = browser.contexts()[0] ?? (browser.newContext ? await browser.newContext() : undefined);
        this.page = context?.pages()[0] ?? (context ? await context.newPage() : null);
        this.cdpEndpoint = owned.wsEndpoint;
        this.closeHook = async () => {
          try {
            await browser.close();
          } catch {
            // Disconnecting from the owned browser is best-effort.
          }
          await owned.close();
        };
      } catch (error) {
        await owned.close();
        throw error;
      }
    } catch (error) {
      throw new AdapterError(
        "NOT_CONNECTED",
        `Unable to launch Playwright: ${errorMessage(error)}`,
      );
    }
  }

  private async result(input: {
    options: ExecuteOptions;
    success: boolean;
    errorCode: ActionErrorCode;
    errorMessage: string | null;
    aborted: boolean;
    executeMs: number;
    screenshot?: AdapterActionResult["screenshot"];
  }): Promise<AdapterActionResult> {
    const page = this.page;
    let url = "about:blank";
    let title = "";
    if (page) {
      url = page.url() || "about:blank";
      try {
        title = await page.title();
      } catch {
        title = "";
      }
    }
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
        url,
        title,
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
      throw new AdapterError("NOT_CONNECTED", "Playwright adapter is not connected.");
    }
  }

  private requirePage(): PlaywrightPageLike {
    if (!this.page) {
      throw new AdapterError("NOT_CONNECTED", "Playwright adapter has no active page.");
    }
    return this.page;
  }
}

async function clickLocator(
  locator: { click(options?: { timeout?: number }): Promise<void> },
  timeout: number,
): Promise<void> {
  await settle(locator.click({ timeout }));
}

async function settle<T>(promise: Promise<T>): Promise<T> {
  void promise.catch(() => undefined);
  return await promise;
}

