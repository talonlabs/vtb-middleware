import type { PlaywrightLaunchResult, PlaywrightPageLike } from "@talonlabs/adapter-playwright";
import type {
  AgentBrowserClient,
  AgentBrowserCommandResult,
  AgentBrowserRunOptions,
} from "@talonlabs/adapter-agent-browser";

export interface ChromiumAvailability {
  playwrightPackage: boolean;
  chromiumBinary: boolean;
  reason: string;
}

interface PlaywrightModule {
  chromium: {
    launch: (opts: { headless?: boolean; args?: string[] }) => Promise<PlaywrightBrowser>;
  };
}

interface PlaywrightBrowser {
  newContext: () => Promise<PlaywrightContext>;
  close: () => Promise<void>;
}

interface PlaywrightContext {
  newPage: () => Promise<PlaywrightPageLike & { goto: PlaywrightPageLike["goto"] }>;
  close: () => Promise<void>;
}

export async function detectChromium(): Promise<ChromiumAvailability> {
  try {
    const playwright = (await import("playwright")) as PlaywrightModule;
    const browser = await playwright.chromium.launch({
      headless: true,
      args: ["--no-sandbox"],
    });
    await browser.close();
    return {
      playwrightPackage: true,
      chromiumBinary: true,
      reason: "Playwright Chromium launched successfully.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const missingPackage = /Cannot find package 'playwright'|Cannot find module 'playwright'/.test(message);
    return {
      playwrightPackage: !missingPackage,
      chromiumBinary: false,
      reason: message,
    };
  }
}

export async function launchChromiumPage(url: string): Promise<PlaywrightLaunchResult> {
  const playwright = (await import("playwright")) as PlaywrightModule;
  const browser = await playwright.chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return {
    page,
    close: async () => {
      await context.close();
      await browser.close();
    },
  };
}

export class PlaywrightAgentBrowserClient implements AgentBrowserClient {
  private page: (PlaywrightPageLike & {
    click?: (selector: string) => Promise<void>;
    fill?: (selector: string, value: string) => Promise<void>;
    locator: PlaywrightPageLike["locator"];
    evaluate: PlaywrightPageLike["evaluate"];
  }) | null = null;
  private closeHook: (() => Promise<void>) | undefined;
  private readonly startUrl: string;
  private nextRef = 1;
  private readonly selectorByRef = new Map<string, string>();

  constructor(startUrl: string) {
    this.startUrl = startUrl;
  }

  async ensurePage(): Promise<void> {
    if (this.page) {
      return;
    }
    const launched = await launchChromiumPage(this.startUrl);
    this.page = launched.page as PlaywrightPageLike;
    this.closeHook = launched.close;
  }

  async run(args: string[], options: AgentBrowserRunOptions = {}): Promise<AgentBrowserCommandResult> {
    throwIfAborted(options.signal);
    await this.ensurePage();
    const page = this.page;
    if (!page) {
      return { success: false, error: "Chromium page is not available", code: "not_connected" };
    }
    const [command, ...rest] = args;
    try {
      switch (command) {
        case "open":
        case "goto": {
          const url = rest[0] ?? this.startUrl;
          if (url !== "about:blank") {
            await page.goto(url, { waitUntil: "domcontentloaded" });
          }
          return { success: true, data: { url: page.url(), title: await page.title() } };
        }
        case "snapshot":
          return await this.snapshot(page);
        case "click": {
          const selector = this.resolveSelector(rest[0] ?? "");
          await page.locator(selector).click();
          return { success: true, data: { url: page.url(), title: await page.title() } };
        }
        case "fill": {
          const selector = this.resolveSelector(rest[0] ?? "");
          await page.locator(selector).fill(rest.slice(1).join(" "));
          return { success: true, data: {} };
        }
        case "type": {
          const selector = this.resolveSelector(rest[0] ?? "");
          const locator = page.locator(selector);
          if (locator.type) {
            await locator.type(rest.slice(1).join(" "));
          } else {
            await locator.fill(rest.slice(1).join(" "));
          }
          return { success: true, data: {} };
        }
        case "select": {
          const selector = this.resolveSelector(rest[0] ?? "");
          const tagName = await page.evaluate(
            (target) => document.querySelector(target)?.tagName.toLowerCase() ?? "",
            selector,
          );
          if (tagName !== "select") {
            return {
              success: false,
              error: "Element is not a <select> element",
              code: "not_a_select",
            };
          }
          await page.locator(selector).selectOption(rest[1] ?? "");
          return { success: true, data: {} };
        }
        case "scroll":
        case "scrollintoview":
          return { success: true, data: {} };
        case "screenshot": {
          const bytes = await page.screenshot({ type: "png" });
          return {
            success: true,
            data: {
              mimeType: "image/png",
              base64: Buffer.from(bytes).toString("base64"),
              width: page.viewportSize()?.width ?? 1280,
              height: page.viewportSize()?.height ?? 720,
            },
          };
        }
        case "get":
          if (rest[0] === "url") {
            return { success: true, data: { url: page.url() } };
          }
          if (rest[0] === "title") {
            return { success: true, data: { title: await page.title() } };
          }
          return { success: false, error: `Unknown get ${rest[0] ?? ""}`, code: "unknown" };
        case "close":
          await this.close();
          return { success: true, data: {} };
        default:
          return { success: false, error: `Unknown command ${command ?? ""}`, code: "unknown" };
      }
    } catch (error) {
      if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
        throw abortError();
      }
      return {
        success: false,
        error: error instanceof Error ? error.message : "Agent Browser Chromium command failed",
        code: "unknown",
      };
    }
  }

  async close(): Promise<void> {
    if (this.closeHook) {
      await this.closeHook();
      this.closeHook = undefined;
    }
    this.page = null;
  }

  async readStatus(): Promise<string> {
    await this.ensurePage();
    const page = this.page;
    if (!page) {
      return "";
    }
    return page.evaluate(() => {
      return document.getElementById("status")?.getAttribute("data-status") ?? "";
    });
  }

  private async snapshot(page: PlaywrightPageLike): Promise<AgentBrowserCommandResult> {
    const extracted = await page.evaluate(() => {
      const interactiveRoles: Record<string, true> = {
        button: true,
        link: true,
        textbox: true,
        searchbox: true,
        checkbox: true,
        radio: true,
        switch: true,
        combobox: true,
        listbox: true,
        option: true,
        menuitem: true,
        menuitemcheckbox: true,
        menuitemradio: true,
        tab: true,
        slider: true,
        spinbutton: true,
        treeitem: true,
        gridcell: true,
        row: true,
        scrollbar: true,
      };
      const controlTags: Record<string, true> = {
        input: true,
        select: true,
        textarea: true,
        button: true,
      };
      const collapse = (value: string | null | undefined): string =>
        (value ?? "").replace(/\s+/g, " ").trim();
      const escapeId = (value: string): string => {
        if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
          return CSS.escape(value);
        }
        return value.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
      };
      const escapeAttr = (value: string): string =>
        value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const hasHiddenAncestor = (element: Element): boolean => {
        let current: Element | null = element;
        while (current) {
          if (current.hasAttribute("hidden") || current.hasAttribute("inert")) {
            return true;
          }
          const ariaHidden = current.getAttribute("aria-hidden");
          if (ariaHidden && ariaHidden.trim().toLowerCase() === "true") {
            return true;
          }
          current = current.parentElement;
        }
        return false;
      };
      const isDisabled = (element: HTMLElement, attributes: Record<string, string>): boolean => {
        if (
          attributes.disabled !== undefined ||
          (attributes["aria-disabled"] ?? "").trim().toLowerCase() === "true" ||
          attributes.inert !== undefined
        ) {
          return true;
        }
        if ((element as HTMLInputElement).disabled === true) {
          return true;
        }
        let current: Element | null = element.parentElement;
        while (current) {
          if (current.hasAttribute("inert")) {
            return true;
          }
          const ariaDisabled = current.getAttribute("aria-disabled");
          if (ariaDisabled && ariaDisabled.trim().toLowerCase() === "true") {
            return true;
          }
          if (current.tagName.toLowerCase() === "fieldset" && current.hasAttribute("disabled")) {
            return true;
          }
          current = current.parentElement;
        }
        return false;
      };
      const isOffscreen = (rect: DOMRect, style: CSSStyleDeclaration): boolean => {
        if (rect.width <= 0 || rect.height <= 0) {
          return true;
        }
        if (rect.right <= -5000 || rect.bottom <= -5000) {
          return true;
        }
        const clip = style.getPropertyValue("clip").trim();
        if (/^rect\(\s*0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?\s*\)$/i.test(clip)) {
          return true;
        }
        const clipPath = style.getPropertyValue("clip-path").trim();
        if (/^inset\(\s*100%\s*\)$/i.test(clipPath)) {
          return true;
        }
        if (style.position === "absolute" || style.position === "fixed") {
          const left = Number.parseFloat(style.left);
          const top = Number.parseFloat(style.top);
          if ((Number.isFinite(left) && left <= -999) || (Number.isFinite(top) && top <= -999)) {
            return true;
          }
        }
        return false;
      };

      const labelTexts = new WeakMap<Element, string>();
      const labelTextFor = (label: Element): string => {
        const cached = labelTexts.get(label);
        if (cached !== undefined) {
          return cached;
        }
        const ariaLabel = collapse(label.getAttribute("aria-label"));
        if (ariaLabel.length > 0) {
          labelTexts.set(label, ariaLabel);
          return ariaLabel;
        }
        const parts: string[] = [];
        const collect = (node: Node): void => {
          if (node.nodeType === 3) {
            const value = collapse(node.nodeValue);
            if (value.length > 0) {
              parts.push(value);
            }
            return;
          }
          if (node.nodeType !== 1 || controlTags[(node as HTMLElement).tagName.toLowerCase()] === true) {
            return;
          }
          for (const child of Array.from(node.childNodes)) {
            collect(child);
          }
        };
        collect(label);
        const text = collapse(parts.join(" ")) || collapse(label.textContent);
        labelTexts.set(label, text);
        return text;
      };
      const labelsByFor = new Map<string, string[]>();
      for (const label of Array.from(document.querySelectorAll("label"))) {
        const htmlFor = collapse(label.getAttribute("for"));
        if (htmlFor.length === 0) {
          continue;
        }
        const text = labelTextFor(label);
        if (text.length === 0) {
          continue;
        }
        const existing = labelsByFor.get(htmlFor) ?? [];
        if (!existing.includes(text)) {
          existing.push(text);
        }
        labelsByFor.set(htmlFor, existing);
      }
      const referencedText = (
        idList: string | null,
        visited: Set<Element> = new Set(),
        depth = 0,
      ): string => {
        if (!idList || depth > 4) {
          return "";
        }
        const parts: string[] = [];
        const seen = new Set<string>();
        for (const rawId of idList.split(/\s+/)) {
          const id = rawId.trim();
          if (id.length === 0 || seen.has(id)) {
            continue;
          }
          seen.add(id);
          const referenced = document.getElementById(id);
          if (!referenced || visited.has(referenced)) {
            continue;
          }
          visited.add(referenced);
          let value = collapse(referenced.getAttribute("aria-label"));
          if (value.length === 0) {
            const nested = referenced.getAttribute("aria-labelledby");
            if (nested) {
              value = referencedText(nested, visited, depth + 1);
            }
          }
          if (value.length === 0) {
            value = collapse(referenced.textContent);
          }
          if (value.length === 0) {
            value = collapse(referenced.getAttribute("title"));
          }
          visited.delete(referenced);
          if (value.length > 0 && !parts.includes(value)) {
            parts.push(value);
          }
        }
        return parts.join(" ");
      };
      const accessibleNameFor = (
        element: HTMLElement,
        tag: string,
        attributes: Record<string, string>,
      ): string => {
        const labelledBy = referencedText(element.getAttribute("aria-labelledby"));
        if (labelledBy.length > 0) {
          return labelledBy;
        }
        const ariaLabel = collapse(element.getAttribute("aria-label"));
        if (ariaLabel.length > 0) {
          return ariaLabel;
        }
        const labelParts: string[] = [];
        const htmlId = collapse(element.getAttribute("id"));
        if (htmlId.length > 0) {
          for (const value of labelsByFor.get(htmlId) ?? []) {
            if (!labelParts.includes(value)) {
              labelParts.push(value);
            }
          }
        }
        let ancestor: Element | null = element.parentElement;
        while (ancestor) {
          if (ancestor.tagName.toLowerCase() === "label") {
            const value = labelTextFor(ancestor);
            if (value.length > 0 && !labelParts.includes(value)) {
              labelParts.push(value);
            }
          }
          ancestor = ancestor.parentElement;
        }
        if (labelParts.length > 0) {
          return labelParts.join(" ");
        }
        const type = (attributes.type ?? "").trim().toLowerCase();
        if (
          tag === "input" &&
          (type === "submit" || type === "button" || type === "reset" || type === "image")
        ) {
          const value = collapse(attributes.value);
          if (value.length > 0) {
            return value;
          }
        }
        if (
          tag === "textarea" ||
          (tag === "input" &&
            !["button", "submit", "reset", "checkbox", "radio", "hidden", "image", "file", "range", "color"].includes(type))
        ) {
          const placeholder = collapse(element.getAttribute("placeholder"));
          if (placeholder.length > 0) {
            return placeholder;
          }
        }
        const alt = collapse(element.getAttribute("alt"));
        if (alt.length > 0 && (tag === "img" || tag === "area" || (tag === "input" && type === "image"))) {
          return alt;
        }
        if (tag !== "input" && tag !== "select" && tag !== "textarea") {
          const text = collapse(element.innerText || element.textContent);
          if (text.length > 0) {
            return text;
          }
        }
        const title = collapse(element.getAttribute("title"));
        if (title.length > 0) {
          return title;
        }
        const describedBy = referencedText(element.getAttribute("aria-describedby"));
        if (describedBy.length > 0) {
          return describedBy;
        }
        return collapse(attributes.name) || collapse(attributes.value) || "";
      };
      const roleFor = (
        element: HTMLElement,
        tag: string,
        attributes: Record<string, string>,
      ): string => {
        if (tag === "input" && (attributes.type ?? "").trim().toLowerCase() === "hidden") {
          return "";
        }
        const explicit = collapse(attributes.role);
        if (explicit.length > 0) {
          return explicit.toLowerCase().split(/\s+/)[0] ?? "";
        }
        if (tag === "a" && element.hasAttribute("href")) {
          return "link";
        }
        if (tag === "button" || tag === "summary") {
          return "button";
        }
        if (tag === "select") {
          return element.hasAttribute("multiple") ? "listbox" : "combobox";
        }
        if (tag === "textarea") {
          return "textbox";
        }
        if (tag === "option") {
          return "option";
        }
        const contentEditable = attributes.contenteditable;
        if (
          contentEditable !== undefined &&
          ["", "true", "plaintext-only"].includes(contentEditable.trim().toLowerCase())
        ) {
          return "textbox";
        }
        if (tag === "input") {
          const type = (attributes.type ?? "text").trim().toLowerCase();
          if (type === "checkbox") return "checkbox";
          if (type === "radio") return "radio";
          if (type === "submit" || type === "button" || type === "reset" || type === "image") return "button";
          if (type === "search") return "searchbox";
          if (type === "range") return "slider";
          if (type === "number") return "spinbutton";
          return "textbox";
        }
        if (attributes.onclick !== undefined) {
          return "button";
        }
        return "";
      };
      const selectorFor = (element: HTMLElement): string => {
        const id = collapse(element.getAttribute("id"));
        if (id.length > 0) {
          return `#${escapeId(id)}`;
        }
        const testId = collapse(element.getAttribute("data-testid"));
        if (testId.length > 0) {
          return `[data-testid="${escapeAttr(testId)}"]`;
        }
        const parts: string[] = [];
        let current: Element | null = element;
        while (current && current.nodeType === 1) {
          const tag = current.tagName.toLowerCase();
          const currentId = collapse(current.getAttribute("id"));
          if (currentId.length > 0) {
            parts.unshift(`#${escapeId(currentId)}`);
            break;
          }
          let position = 1;
          let sibling = current.previousElementSibling;
          while (sibling) {
            if (sibling.tagName === current.tagName) {
              position += 1;
            }
            sibling = sibling.previousElementSibling;
          }
          parts.unshift(`${tag}:nth-of-type(${position})`);
          if (current.parentElement === document.body) {
            parts.unshift("body");
            break;
          }
          current = current.parentElement;
        }
        return parts.length > 0 ? parts.join(" > ") : "body";
      };

      const selector = [
        "a[href]",
        "button",
        "input:not([type='hidden'])",
        "select",
        "textarea",
        "summary",
        "option",
        "[contenteditable]",
        "[role]",
        "[onclick]",
      ].join(",");
      const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
      const elements = [];
      for (const element of nodes) {
        const tagName = element.tagName.toLowerCase();
        const attributes: Record<string, string> = {};
        for (const attribute of Array.from(element.attributes)) {
          attributes[attribute.name] = attribute.value;
        }
        const role = roleFor(element, tagName, attributes);
        if (interactiveRoles[role] !== true) {
          continue;
        }
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        const hidden =
          hasHiddenAncestor(element) ||
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse" ||
          isOffscreen(rect, style);
        const visible = !hidden;
        const enabled = !isDisabled(element, attributes);
        const id = element.getAttribute("id");
        const rawText =
          tagName === "input" || tagName === "textarea" || tagName === "select"
            ? (element as HTMLInputElement).value || ""
            : element.innerText || element.textContent || "";
        elements.push({
          id,
          role,
          name: accessibleNameFor(element, tagName, attributes),
          tagName,
          text: collapse(rawText),
          attributes,
          selector: selectorFor(element),
          boundingBox: {
            x: rect.x,
            y: rect.y,
            width: Math.max(0, rect.width),
            height: Math.max(0, rect.height),
          },
          visible,
          enabled,
          focused: document.activeElement === element,
        });
      }
      return elements;
    });

    const refs: Record<string, Record<string, unknown>> = {};
    const lines: string[] = [`Page: ${await page.title()}`, `URL: ${page.url()}`];
    this.selectorByRef.clear();
    this.nextRef = 1;
    for (const element of extracted) {
      const ref = `e${this.nextRef++}`;
      this.selectorByRef.set(ref, element.selector);
      refs[ref] = {
        role: element.role,
        name: element.name,
        elementId: element.id ? `el_${element.id}` : `el_${ref}`,
        tagName: element.tagName,
        text: element.text,
        attributes: element.attributes,
        boundingBox: element.boundingBox,
        visible: element.visible,
        enabled: element.enabled,
        focused: element.focused,
      };
      lines.push(`@${ref} [${element.role}] "${element.name}"`);
    }
    return {
      success: true,
      data: {
        snapshot: lines.join("\n"),
        refs,
        origin: page.url(),
        url: page.url(),
        title: await page.title(),
        viewport: page.viewportSize() ?? { width: 1280, height: 720 },
      },
    };
  }

  private resolveSelector(selector: string): string {
    const ref = selector.startsWith("@") ? selector.slice(1) : selector;
    return this.selectorByRef.get(ref) ?? selector;
  }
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
