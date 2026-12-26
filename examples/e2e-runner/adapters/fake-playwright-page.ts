import type {
  PlaywrightLocatorLike,
  PlaywrightPageLike,
} from "@talonlabs/adapter-playwright";
import {
  applyClick,
  applyType,
  findBySelector,
  resetPage,
  type AppElement,
  type AppPageState,
} from "../app/model.ts";

const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export interface FakePlaywrightPageOptions {
  page: AppPageState;
  actionDelayMs?: number;
}

export class DemoPlaywrightPage implements PlaywrightPageLike {
  readonly mouse: PlaywrightPageLike["mouse"];
  readonly page: AppPageState;
  private readonly actionDelayMs: number;

  constructor(options: FakePlaywrightPageOptions) {
    this.page = options.page;
    this.actionDelayMs = options.actionDelayMs ?? 0;
    this.mouse = {
      wheel: async () => undefined,
    };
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
      throw new Error(`Navigation failed: unsupported URL ${url}`);
    }
    resetPage(this.page, url);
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
    const elements = this.page.elements
      .filter((element) => includeHidden || element.visible)
      .map((element) => ({
        elementId: element.elementId,
        role: element.role,
        accessibleName: element.accessibleName,
        text: element.role === "textbox" ? element.value : element.text,
        tagName: element.tagName,
        attributes: { ...element.attributes },
        boundingBox: { ...element.boundingBox },
        visible: element.visible,
        enabled: element.enabled,
        focused: element.focused,
        selector: element.selector,
      }));
    return {
      url: this.page.url,
      title: this.page.title,
      viewport: { ...this.page.viewport },
      pageLanguage: "mixed",
      elements,
    } as T;
  }

  locator(selector: string): PlaywrightLocatorLike {
    return new DemoLocator(this, selector);
  }

  async delay(): Promise<void> {
    if (this.actionDelayMs <= 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, this.actionDelayMs));
  }

  click(element: AppElement): void {
    applyClick(this.page, element);
  }

  type(element: AppElement, text: string, clear: boolean): void {
    applyType(this.page, element, text, clear);
  }

  find(selector: string): AppElement | undefined {
    return findBySelector(this.page, selector);
  }
}

class DemoLocator implements PlaywrightLocatorLike {
  constructor(
    private readonly page: DemoPlaywrightPage,
    private readonly selector: string,
  ) {}

  async click(): Promise<void> {
    await this.page.delay();
    this.page.click(this.requireInteractable());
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
    this.page.type(this.requireInteractable(), text, false);
  }

  async selectOption(value: string | { value?: string; label?: string }): Promise<string[]> {
    const resolved = typeof value === "string" ? value : (value.value ?? value.label ?? "");
    return [resolved];
  }

  async boundingBox(): Promise<{ x: number; y: number; width: number; height: number } | null> {
    return this.lookup().boundingBox;
  }

  async isVisible(): Promise<boolean> {
    return this.lookup().visible;
  }

  async isEnabled(): Promise<boolean> {
    return this.lookup().enabled;
  }

  private lookup(): AppElement {
    const element = this.page.find(this.selector);
    if (!element) {
      throw new Error(`No element matches selector ${this.selector}`);
    }
    return element;
  }

  private requireInteractable(): AppElement {
    const element = this.lookup();
    if (!element.visible || !element.enabled) {
      throw new Error(`Element ${this.selector} is not visible or enabled`);
    }
    return element;
  }
}
