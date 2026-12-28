import { STANDARD_CONFORMANCE_PAGE, type MockElement, type MockPage } from "@talonlabs/adapter-spi";
import type {
  AgentBrowserClient,
  AgentBrowserCommandResult,
  AgentBrowserRunOptions,
} from "../src/client.ts";

const ONE_BY_ONE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export interface FakeAgentBrowserClientOptions {
  page?: MockPage;
  actionDelayMs?: number;
}

export class FakeAgentBrowserClient implements AgentBrowserClient {
  readonly commands: string[][] = [];
  private page: MockPage;
  private readonly actionDelayMs: number;
  private connected = false;
  private nextRef = 1;
  private readonly refByFingerprint = new Map<string, string>();

  constructor(options: FakeAgentBrowserClientOptions = {}) {
    this.page = structuredClone(options.page ?? STANDARD_CONFORMANCE_PAGE);
    this.actionDelayMs = options.actionDelayMs ?? 0;
    this.assignRefs();
  }

  async run(args: string[], options: AgentBrowserRunOptions = {}): Promise<AgentBrowserCommandResult> {
    this.commands.push([...args]);
    throwIfAborted(options.signal);
    await this.delay(options.signal);

    const [command, ...rest] = args;
    switch (command) {
      case "open":
      case "goto":
        return this.open(rest[0] ?? "");
      case "snapshot":
        return this.snapshot();
      case "click":
        return this.click(rest[0] ?? "");
      case "fill":
        return this.fill(rest[0] ?? "", rest.slice(1).join(" "));
      case "type":
        return this.type(rest[0] ?? "", rest.slice(1).join(" "));
      case "select":
        return this.select(rest[0] ?? "", rest[1] ?? "");
      case "scroll":
        return this.scroll(rest[0] ?? "down", Number(rest[1] ?? "300"));
      case "scrollintoview":
        return this.scrollIntoView(rest[0] ?? "");
      case "screenshot":
        return this.screenshot();
      case "get":
        return this.get(rest[0] ?? "");
      case "close":
        this.connected = false;
        return { success: true, data: {} };
      default:
        return { success: false, error: `Unknown command ${command ?? ""}`, code: "unknown" };
    }
  }

  async close(): Promise<void> {
    this.connected = false;
  }

  markConnected(): void {
    this.connected = true;
  }

  forceUrl(url: string): void {
    this.page.url = url;
  }

  private open(url: string): AgentBrowserCommandResult {
    if (!/^https?:\/\//.test(url) && url !== "about:blank") {
      return { success: false, error: `Navigation failed for ${url}`, code: "navigation_failed" };
    }
    this.connected = true;
    if (url !== "about:blank") {
      this.page.url = url;
      this.page.title = url.includes("example.test/conformance")
        ? "Conformance Fixture"
        : `Navigated to ${url}`;
      this.page.scrollX = 0;
      this.page.scrollY = 0;
    }
    return { success: true, data: { url: this.page.url, title: this.page.title } };
  }

  private snapshot(): AgentBrowserCommandResult {
    this.assignRefs();
    const refs: Record<string, Record<string, unknown>> = {};
    const lines: string[] = [`Page: ${this.page.title}`, `URL: ${this.page.url}`];
    for (const element of this.page.elements.filter((item) => item.visible)) {
      const ref = this.refByFingerprint.get(element.fingerprint) ?? `e${this.nextRef++}`;
      refs[ref] = {
        role: element.role,
        name: element.accessibleName,
        fingerprint: element.fingerprint,
        elementId: element.elementId,
        tagName: element.tagName,
        text: element.text,
        attributes: {
          ...element.attributes,
          ...(element.options && element.options.length > 0 ? { options: element.options.join(",") } : {}),
        },
        boundingBox: { ...element.boundingBox },
        visible: element.visible,
        enabled: element.enabled,
        focused: element.focused,
      };
      lines.push(`@${ref} [${element.role}] "${element.accessibleName}"`);
    }
    return {
      success: true,
      data: {
        snapshot: lines.join("\n"),
        refs,
        origin: this.page.url,
        title: this.page.title,
        viewport: { ...this.page.viewport },
      },
    };
  }

  private click(selector: string): AgentBrowserCommandResult {
    const element = this.require(selector);
    if (!element) {
      return missing(selector);
    }
    if (!element.enabled || !element.visible) {
      return { success: false, error: "Element is not interactable", code: "not_interactable" };
    }
    this.focus(element.fingerprint);
    if (element.accessibleName === "Submit") {
      this.page.title = "Submitted";
    }
    return { success: true, data: { url: this.page.url, title: this.page.title } };
  }

  private fill(selector: string, text: string): AgentBrowserCommandResult {
    const element = this.require(selector);
    if (!element) {
      return missing(selector);
    }
    if (element.role !== "textbox") {
      return { success: false, error: "Element is not editable", code: "not_editable" };
    }
    element.value = text;
    element.text = text;
    this.focus(element.fingerprint);
    return { success: true, data: {} };
  }

  private type(selector: string, text: string): AgentBrowserCommandResult {
    const element = this.require(selector);
    if (!element) {
      return missing(selector);
    }
    const next = `${element.value ?? ""}${text}`;
    element.value = next;
    element.text = next;
    this.focus(element.fingerprint);
    return { success: true, data: {} };
  }

  private select(selector: string, value: string): AgentBrowserCommandResult {
    const element = this.require(selector);
    if (!element) {
      return missing(selector);
    }
    if (!element.options?.includes(value)) {
      return { success: false, error: `Unknown option ${value}`, code: "option_not_found" };
    }
    element.value = value;
    element.text = value;
    this.focus(element.fingerprint);
    return { success: true, data: {} };
  }

  private scroll(direction: string, amount: number): AgentBrowserCommandResult {
    if (direction === "down") {
      this.page.scrollY += amount;
    } else if (direction === "up") {
      this.page.scrollY = Math.max(0, this.page.scrollY - amount);
    } else if (direction === "right") {
      this.page.scrollX += amount;
    } else {
      this.page.scrollX = Math.max(0, this.page.scrollX - amount);
    }
    return { success: true, data: { scrollX: this.page.scrollX, scrollY: this.page.scrollY } };
  }

  get scrollY(): number {
    return this.page.scrollY;
  }

  private scrollIntoView(selector: string): AgentBrowserCommandResult {
    const element = this.require(selector);
    if (!element) {
      return missing(selector);
    }
    const viewportHeight = this.page.viewport.height;
    const top = element.boundingBox.y;
    const bottom = top + element.boundingBox.height;
    if (top < this.page.scrollY) {
      this.page.scrollY = Math.max(0, top);
    } else if (bottom > this.page.scrollY + viewportHeight) {
      this.page.scrollY = Math.max(0, bottom - viewportHeight);
    }
    this.focus(element.fingerprint);
    return { success: true, data: { scrollY: this.page.scrollY } };
  }

  private screenshot(): AgentBrowserCommandResult {
    return {
      success: true,
      data: {
        mimeType: "image/png",
        base64: ONE_BY_ONE_PNG,
        width: this.page.viewport.width,
        height: this.page.viewport.height,
      },
    };
  }

  private get(what: string): AgentBrowserCommandResult {
    if (what === "url") {
      return { success: true, data: { url: this.page.url } };
    }
    if (what === "title") {
      return { success: true, data: { title: this.page.title } };
    }
    return { success: false, error: `Unknown get ${what}`, code: "unknown" };
  }

  private require(selector: string): MockElement | undefined {
    const ref = selector.startsWith("@") ? selector.slice(1) : selector;
    for (const [fingerprint, assigned] of this.refByFingerprint) {
      if (assigned === ref || fingerprint === selector) {
        return this.page.elements.find((element) => element.fingerprint === fingerprint);
      }
    }
    return this.page.elements.find(
      (element) => element.fingerprint === selector || `#${element.attributes.id}` === selector,
    );
  }

  private assignRefs(): void {
    for (const element of this.page.elements) {
      if (!this.refByFingerprint.has(element.fingerprint)) {
        this.refByFingerprint.set(element.fingerprint, `e${this.nextRef}`);
        this.nextRef += 1;
      }
    }
  }

  private focus(fingerprint: string): void {
    for (const element of this.page.elements) {
      element.focused = element.fingerprint === fingerprint;
    }
  }

  private async delay(signal?: AbortSignal): Promise<void> {
    if (this.actionDelayMs <= 0) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, this.actionDelayMs);
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortError());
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

function missing(selector: string): AgentBrowserCommandResult {
  return { success: false, error: `Unknown ref: ${selector}`, code: "not_found" };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw abortError();
  }
}

function abortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function createConformanceAgentBrowserClient(
  options: FakeAgentBrowserClientOptions = {},
): FakeAgentBrowserClient {
  return new FakeAgentBrowserClient(options);
}
