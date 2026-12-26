import type {
  AgentBrowserClient,
  AgentBrowserCommandResult,
  AgentBrowserRunOptions,
} from "@talonlabs/adapter-agent-browser";
import {
  applyClick,
  applyType,
  findBySelector,
  resetPage,
  type AppElement,
  type AppPageState,
} from "../app/model.ts";

const ONE_BY_ONE_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export interface DemoAgentBrowserClientOptions {
  page: AppPageState;
  actionDelayMs?: number;
}

export class DemoAgentBrowserClient implements AgentBrowserClient {
  readonly commands: string[][] = [];
  readonly page: AppPageState;
  private readonly actionDelayMs: number;
  private nextRef = 1;
  private readonly refById = new Map<string, string>();

  constructor(options: DemoAgentBrowserClientOptions) {
    this.page = options.page;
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
        return { success: true, data: {} };
      case "scroll":
      case "scrollintoview":
        return { success: true, data: {} };
      case "screenshot":
        return {
          success: true,
          data: {
            mimeType: "image/png",
            base64: ONE_BY_ONE_PNG,
            width: this.page.viewport.width,
            height: this.page.viewport.height,
          },
        };
      case "get":
        return this.get(rest[0] ?? "");
      case "close":
        return { success: true, data: {} };
      default:
        return { success: false, error: `Unknown command ${command ?? ""}`, code: "unknown" };
    }
  }

  async close(): Promise<void> {
    return;
  }

  private open(url: string): AgentBrowserCommandResult {
    if (!/^https?:\/\//.test(url) && url !== "about:blank") {
      return { success: false, error: `Navigation failed for ${url}`, code: "navigation_failed" };
    }
    if (url !== "about:blank") {
      resetPage(this.page, url);
    }
    return { success: true, data: { url: this.page.url, title: this.page.title } };
  }

  private snapshot(): AgentBrowserCommandResult {
    this.assignRefs();
    const refs: Record<string, Record<string, unknown>> = {};
    const lines: string[] = [`Page: ${this.page.title}`, `URL: ${this.page.url}`];
    for (const element of this.page.elements.filter((item) => item.visible)) {
      const id = element.attributes.id ?? element.elementId;
      const ref = this.refById.get(id) ?? `e${this.nextRef++}`;
      refs[ref] = {
        role: element.role,
        name: element.accessibleName,
        fingerprint: element.fingerprint,
        elementId: element.elementId,
        tagName: element.tagName,
        text: element.role === "textbox" ? element.value : element.text,
        attributes: { ...element.attributes },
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
        url: this.page.url,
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
    applyClick(this.page, element);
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
    applyType(this.page, element, text, true);
    return { success: true, data: {} };
  }

  private type(selector: string, text: string): AgentBrowserCommandResult {
    const element = this.require(selector);
    if (!element) {
      return missing(selector);
    }
    applyType(this.page, element, text, false);
    return { success: true, data: {} };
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

  private require(selector: string): AppElement | undefined {
    const ref = selector.startsWith("@") ? selector.slice(1) : selector;
    for (const [id, assigned] of this.refById) {
      if (assigned === ref) {
        return this.page.elements.find((element) => element.attributes.id === id);
      }
    }
    return findBySelector(this.page, selector);
  }

  private assignRefs(): void {
    for (const element of this.page.elements) {
      const id = element.attributes.id ?? element.elementId;
      if (!this.refById.has(id)) {
        this.refById.set(id, `e${this.nextRef}`);
        this.nextRef += 1;
      }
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
