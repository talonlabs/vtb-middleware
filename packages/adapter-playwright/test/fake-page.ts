import { STANDARD_CONFORMANCE_PAGE, type MockElement, type MockPage } from "@talonlabs/adapter-spi";
import type {
  PlaywrightLocatorLike,
  PlaywrightPageLike,
} from "../src/page.ts";

const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export interface FakePlaywrightPageOptions {
  page?: MockPage;
  detachOnce?: Set<string>;
  staleOnce?: Set<string>;
  onDetach?: (page: MockPage) => void;
  actionDelayMs?: number;
}

interface ExtractedPage {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  pageLanguage: "en" | "zh" | "mixed" | "unknown";
  elements: Array<{
    elementId: string;
    role: string;
    accessibleName: string;
    text: string;
    tagName: string;
    attributes: Record<string, string>;
    boundingBox: { x: number; y: number; width: number; height: number };
    visible: boolean;
    enabled: boolean;
    focused: boolean;
    selector: string;
  }>;
}

export class FakePlaywrightPage implements PlaywrightPageLike {
  readonly mouse: PlaywrightPageLike["mouse"];
  private page: MockPage;
  private readonly detachOnce: Set<string>;
  private readonly staleOnce: Set<string>;
  private readonly onDetach: ((page: MockPage) => void) | undefined;
  private readonly actionDelayMs: number;
  closed = false;
  wheelCount = 0;
  scrollIntoViewCount = 0;

  constructor(options: FakePlaywrightPageOptions = {}) {
    this.page = structuredClone(options.page ?? STANDARD_CONFORMANCE_PAGE);
    this.detachOnce = new Set(options.detachOnce ?? []);
    this.staleOnce = new Set(options.staleOnce ?? []);
    this.onDetach = options.onDetach;
    this.actionDelayMs = options.actionDelayMs ?? 0;
    this.mouse = {
      wheel: async (deltaX: number, deltaY: number) => {
        this.wheelCount += 1;
        this.page.scrollX = Math.max(0, this.page.scrollX + deltaX);
        this.page.scrollY = Math.max(0, this.page.scrollY + deltaY);
      },
    };
  }

  get scrollY(): number {
    return this.page.scrollY;
  }

  url(): string {
    return this.page.url;
  }

  async title(): Promise<string> {
    return this.page.title;
  }

  viewportSize(): { width: number; height: number } | null {
    return { ...this.page.viewport };
  }

  async goto(url: string): Promise<unknown> {
    if (!/^https?:\/\//.test(url)) {
      const error = new Error(`Navigation failed: unsupported URL ${url}`);
      error.name = "Error";
      throw error;
    }
    this.page.url = url;
    this.page.title = `Navigated to ${url}`;
    this.page.scrollX = 0;
    this.page.scrollY = 0;
    return { ok: true };
  }

  async screenshot(): Promise<Buffer> {
    return Buffer.from(ONE_BY_ONE_PNG);
  }

  async evaluate<T>(_fn?: unknown, arg?: unknown): Promise<T> {
    const includeHidden =
      typeof arg === "object" && arg !== null && "includeHidden" in arg
        ? Boolean((arg as { includeHidden?: boolean }).includeHidden)
        : false;
    return this.extract(includeHidden) as T;
  }

  locator(selector: string): PlaywrightLocatorLike {
    return new FakeLocator(this, selector);
  }

  find(selector: string): MockElement | undefined {
    return this.page.elements.find((element) => selectorFor(element) === selector);
  }

  consumeDetach(selector: string): boolean {
    if (!this.detachOnce.has(selector)) {
      return false;
    }
    this.detachOnce.delete(selector);
    this.onDetach?.(this.page);
    return true;
  }

  consumeStale(selector: string): boolean {
    if (!this.staleOnce.has(selector)) {
      return false;
    }
    this.staleOnce.delete(selector);
    this.onDetach?.(this.page);
    return true;
  }

  async delay(): Promise<void> {
    if (this.actionDelayMs <= 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, this.actionDelayMs));
  }

  click(element: MockElement): void {
    this.focus(element.fingerprint);
    if (element.accessibleName === "Submit") {
      this.page.title = "Submitted";
    }
  }

  type(element: MockElement, text: string, clear: boolean): void {
    const next = clear ? text : `${element.value ?? ""}${text}`;
    element.value = next;
    element.text = next;
    this.focus(element.fingerprint);
  }

  select(element: MockElement, value: string): void {
    if (!element.options?.includes(value)) {
      throw new Error(`Unknown option ${value}`);
    }
    element.value = value;
    element.text = value;
    this.focus(element.fingerprint);
  }

  private extract(includeHidden: boolean): ExtractedPage {
    const elements = this.page.elements
      .filter((element) => includeHidden || element.visible)
      .map((element) => ({
        elementId: element.elementId,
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
        selector: selectorFor(element),
      }));
    return {
      url: this.page.url,
      title: this.page.title,
      viewport: { ...this.page.viewport },
      pageLanguage: "en",
      elements,
    };
  }

  scrollElementIntoView(element: MockElement): void {
    this.scrollIntoViewCount += 1;
    const viewportHeight = this.page.viewport.height;
    const top = element.boundingBox.y;
    const bottom = top + element.boundingBox.height;
    if (top < this.page.scrollY) {
      this.page.scrollY = Math.max(0, top);
    } else if (bottom > this.page.scrollY + viewportHeight) {
      this.page.scrollY = Math.max(0, bottom - viewportHeight);
    }
    this.focus(element.fingerprint);
  }

  private focus(fingerprint: string): void {
    for (const element of this.page.elements) {
      element.focused = element.fingerprint === fingerprint;
    }
  }
}

class FakeLocator implements PlaywrightLocatorLike {
  constructor(
    private readonly page: FakePlaywrightPage,
    private readonly selector: string,
  ) {}

  async click(): Promise<void> {
    await this.page.delay();
    const element = this.requireInteractable();
    this.page.click(element);
  }

  async fill(value: string): Promise<void> {
    await this.page.delay();
    const element = this.requireInteractable();
    if (element.role !== "textbox") {
      throw new Error("Element is not a textbox");
    }
    this.page.type(element, value, true);
  }

  async type(text: string): Promise<void> {
    await this.page.delay();
    const element = this.requireInteractable();
    this.page.type(element, text, false);
  }

  async selectOption(value: string | { value?: string; label?: string }): Promise<string[]> {
    await this.page.delay();
    const element = this.requireInteractable();
    if (element.tagName.toLowerCase() !== "select") {
      throw new Error("Element is not a <select> element");
    }
    const resolved = typeof value === "string" ? value : (value.value ?? value.label ?? "");
    this.page.select(element, resolved);
    return [resolved];
  }

  async scrollIntoViewIfNeeded(): Promise<void> {
    const element = this.lookupElement();
    this.page.scrollElementIntoView(element);
  }

  async boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> {
    return this.lookupElement().boundingBox;
  }

  async isVisible(): Promise<boolean> {
    return this.lookupElement().visible;
  }

  async isEnabled(): Promise<boolean> {
    return this.lookupElement().enabled;
  }

  private lookupElement(): MockElement {
    const element = this.page.find(this.selector);
    if (!element) {
      throw new Error(`No element matches selector ${this.selector}`);
    }
    return element;
  }

  private requireElement(): MockElement {
    if (this.page.consumeStale(this.selector)) {
      const error = new Error("Stale element reference: element is not attached to the document");
      error.name = "Error";
      throw error;
    }
    if (this.page.consumeDetach(this.selector)) {
      const error = new Error("Element is not attached to the DOM");
      error.name = "Error";
      throw error;
    }
    return this.lookupElement();
  }

  private requireInteractable(): MockElement {
    const element = this.requireElement();
    if (!element.visible || !element.enabled) {
      throw new Error(`Element ${this.selector} is not visible or enabled`);
    }
    return element;
  }
}

export function selectorFor(element: MockElement): string {
  const id = element.attributes.id;
  if (id) {
    return `#${id}`;
  }
  return `[data-vtb-id="${element.elementId}"]`;
}

export function createConformancePlaywrightPage(
  options: FakePlaywrightPageOptions = {},
): FakePlaywrightPage {
  return new FakePlaywrightPage(options);
}
