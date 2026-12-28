import {
  SCHEMA_VERSION,
  parseDOMSnapshot,
  type ActionErrorCode,
  type DOMSnapshot,
  type InteractiveElement,
} from "@talonlabs/protocol";
import type { AdapterCapabilities } from "./capabilities.js";
import { STANDARD_CONFORMANCE_PAGE, type MockPage } from "./conformance/fixture.js";
import { AdapterError } from "./errors.js";
import type {
  AdapterAction,
  AdapterActionResult,
  BrowserAdapter,
  ConnectOptions,
  ExecuteOptions,
  SnapshotOptions,
} from "./types.js";

const MOCK_CAPABILITIES: AdapterCapabilities = {
  adapterId: "mock",
  adapterVersion: "0.2.0",
  displayName: "In-memory Mock Browser",
  actions: ["click", "type", "select", "scroll", "navigate", "screenshot"],
  supportsAbort: true,
  supportsScreenshot: true,
  supportsMultipleTabs: false,
  supportsFrames: false,
  snapshotFormat: "vtb.dom.v1",
};

const ONE_BY_ONE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export interface MockBrowserAdapterOptions {
  page?: MockPage;
  executeDelayMs?: number;
}

export class MockBrowserAdapter implements BrowserAdapter {
  private connected = false;
  private sessionId: string | null = null;
  private snapshotSeq = 0;
  private readonly executeDelayMs: number;
  private page: MockPage;

  constructor(options: MockBrowserAdapterOptions = {}) {
    this.page = structuredClone(options.page ?? STANDARD_CONFORMANCE_PAGE);
    this.executeDelayMs = options.executeDelayMs ?? 0;
  }

  async connect(options: ConnectOptions): Promise<void> {
    if (this.connected) {
      throw new AdapterError("ALREADY_CONNECTED", "Mock adapter is already connected.");
    }
    this.connected = true;
    this.sessionId = options.sessionId;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    this.sessionId = null;
  }

  replacePage(page: MockPage): void {
    this.page = structuredClone(page);
  }

  getCapabilities(): AdapterCapabilities {
    return { ...MOCK_CAPABILITIES, actions: [...MOCK_CAPABILITIES.actions] };
  }

  async captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
    this.assertConnected();
    this.snapshotSeq += 1;
    const snapshot = this.toSnapshot(options.sessionId, options.includeHidden ?? false);
    return parseDOMSnapshot(snapshot);
  }

  async executeAction(
    action: AdapterAction,
    options: ExecuteOptions,
  ): Promise<AdapterActionResult> {
    this.assertConnected();
    const started = Date.now();
    this.throwIfAborted(options.signal);
    await this.delay(this.executeDelayMs, options.signal);
    this.throwIfAborted(options.signal);

    try {
      const screenshot = this.apply(action);
      const executeMs = Date.now() - started;
      return this.result({
        options,
        success: true,
        errorCode: "NONE",
        errorMessage: null,
        aborted: false,
        executeMs,
        screenshot,
      });
    } catch (error) {
      if (error instanceof AdapterError && error.code === "ABORTED") {
        throw error;
      }
      const executeMs = Date.now() - started;
      const code = error instanceof AdapterError ? mapAdapterError(error.code) : "ADAPTER_ERROR";
      const message = error instanceof Error ? error.message : "Unknown adapter failure";
      return this.result({
        options,
        success: false,
        errorCode: code,
        errorMessage: message,
        aborted: false,
        executeMs,
      });
    }
  }

  private apply(action: AdapterAction): AdapterActionResult["screenshot"] | undefined {
    switch (action.type) {
      case "click": {
        const element = this.requireElement(action.fingerprint);
        this.focus(element.fingerprint);
        if (element.accessibleName === "Submit") {
          this.page.title = "Submitted";
        }
        return undefined;
      }
      case "type": {
        const element = this.requireElement(action.fingerprint);
        if (element.role !== "textbox") {
          throw new AdapterError("ELEMENT_NOT_INTERACTABLE", "Target is not a textbox.");
        }
        const next = action.clear === false ? `${element.value ?? ""}${action.text}` : action.text;
        element.value = next;
        element.text = next;
        this.focus(element.fingerprint);
        return undefined;
      }
      case "select": {
        const element = this.requireElement(action.fingerprint);
        if (!element.options?.includes(action.value)) {
          throw new AdapterError("INVALID_ACTION", `Unknown option ${action.value}.`);
        }
        element.value = action.value;
        element.text = action.value;
        this.focus(element.fingerprint);
        return undefined;
      }
      case "scroll": {
        if (action.fingerprint) {
          const element = this.requireElement(action.fingerprint);
          const viewportHeight = this.page.viewport.height;
          const top = element.boundingBox.y;
          const bottom = top + element.boundingBox.height;
          if (top < this.page.scrollY) {
            this.page.scrollY = Math.max(0, top);
          } else if (bottom > this.page.scrollY + viewportHeight) {
            this.page.scrollY = Math.max(0, bottom - viewportHeight);
          }
          this.focus(element.fingerprint);
          return undefined;
        }
        const amount = action.amount ?? 200;
        if (action.direction === "down") {
          this.page.scrollY += amount;
        } else if (action.direction === "up") {
          this.page.scrollY = Math.max(0, this.page.scrollY - amount);
        } else if (action.direction === "right") {
          this.page.scrollX += amount;
        } else {
          this.page.scrollX = Math.max(0, this.page.scrollX - amount);
        }
        return undefined;
      }
      case "navigate": {
        if (!/^https?:\/\//.test(action.url)) {
          throw new AdapterError("NAVIGATION_FAILED", "Only http(s) URLs are supported.");
        }
        this.page.url = action.url;
        this.page.title = `Navigated to ${action.url}`;
        this.page.scrollX = 0;
        this.page.scrollY = 0;
        return undefined;
      }
      case "screenshot": {
        return {
          mimeType: "image/png",
          base64: ONE_BY_ONE_PNG,
          width: action.fullPage ? this.page.viewport.width : this.page.viewport.width,
          height: action.fullPage ? Math.max(this.page.viewport.height, 800) : this.page.viewport.height,
        };
      }
      default: {
        const exhaustive: never = action;
        throw new AdapterError("ACTION_UNSUPPORTED", `Unsupported action ${(exhaustive as AdapterAction).type}`);
      }
    }
  }

  private requireElement(fingerprint: string) {
    const element = this.page.elements.find((item) => item.fingerprint === fingerprint);
    if (!element) {
      throw new AdapterError("ELEMENT_NOT_FOUND", `No element with fingerprint ${fingerprint}.`);
    }
    if (!element.enabled || !element.visible) {
      throw new AdapterError("ELEMENT_NOT_INTERACTABLE", `Element ${fingerprint} is not interactable.`);
    }
    return element;
  }

  private focus(fingerprint: string): void {
    for (const element of this.page.elements) {
      element.focused = element.fingerprint === fingerprint;
    }
  }

  private toSnapshot(sessionId: string, includeHidden: boolean): DOMSnapshot {
    const visible = this.page.elements.filter((element) => includeHidden || element.visible);
    const nameCounts = new Map<string, number>();
    for (const element of visible) {
      if (element.accessibleName.length > 0) {
        nameCounts.set(element.accessibleName, (nameCounts.get(element.accessibleName) ?? 0) + 1);
      }
    }

    const elements: InteractiveElement[] = visible.map((element) => {
      const duplicateCount = nameCounts.get(element.accessibleName) ?? 0;
      const ambiguous = duplicateCount > 1;
      return {
        elementId: element.elementId,
        fingerprint: element.fingerprint,
        role: element.role,
        accessibleName: element.accessibleName,
        text: element.text,
        tagName: element.tagName,
        attributes: {
          ...element.attributes,
          ...(element.options && element.options.length > 0 ? { options: element.options.join(",") } : {}),
        },
        boundingBox: { ...element.boundingBox },
        visible: element.visible,
        enabled: element.enabled,
        focused: element.focused,
        duplicateName: {
          ambiguous,
          duplicateCount: Math.max(duplicateCount, 1),
          sharedAccessibleName: ambiguous ? element.accessibleName : null,
          disambiguationKeys: ambiguous ? [element.attributes.id ?? element.elementId] : [],
        },
        languageHints: {
          accessibleNameLocale: "en",
          textLocale: "en",
        },
      };
    });

    return {
      schemaVersion: SCHEMA_VERSION,
      snapshotId: `snap_mock_${this.snapshotSeq}`,
      sessionId,
      url: this.page.url,
      title: this.page.title,
      capturedAt: new Date().toISOString(),
      viewport: { ...this.page.viewport },
      pageLanguage: "en",
      elements,
    };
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
        url: this.page.url,
        title: this.page.title,
        snapshotId: `snap_mock_${this.snapshotSeq}`,
        interactiveElementCount: this.page.elements.length,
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
      throw new AdapterError("NOT_CONNECTED", "Mock adapter is not connected.");
    }
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
      throw new AdapterError("ABORTED", "Action aborted by voice barge-in.");
    }
  }

  private async delay(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new AdapterError("ABORTED", "Action aborted by voice barge-in."));
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }
}

function mapAdapterError(code: AdapterError["code"]): ActionErrorCode {
  switch (code) {
    case "ELEMENT_NOT_FOUND":
      return "ELEMENT_NOT_FOUND";
    case "ELEMENT_NOT_INTERACTABLE":
      return "ELEMENT_NOT_INTERACTABLE";
    case "TIMEOUT":
      return "TIMEOUT";
    case "ABORTED":
      return "ABORTED";
    case "NAVIGATION_FAILED":
      return "NAVIGATION_FAILED";
    case "ACTION_UNSUPPORTED":
      return "UNSUPPORTED_ACTION";
    case "INVALID_ACTION":
      return "VALIDATION_FAILED";
    default:
      return "ADAPTER_ERROR";
  }
}
