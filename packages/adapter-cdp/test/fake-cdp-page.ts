import { STANDARD_CONFORMANCE_PAGE, type MockElement, type MockPage } from "@talonlabs/adapter-spi";
import type {
  CdpPageInfo,
  CdpPageLike,
  CdpScreenshotOptions,
  CdpScrollDirection,
} from "../src/page.js";
import type { ExtractedCdpPage, ExtractedElement } from "../src/snapshot.js";

const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export interface FakeCdpPageOptions {
  page?: MockPage;
  detachOnce?: Set<string>;
  staleOnce?: Set<string>;
  onDetach?: (page: MockPage) => void;
  actionDelayMs?: number;
}

export function selectorFor(element: MockElement): string {
  const id = element.attributes.id;
  if (id) {
    return `#${id}`;
  }
  return `[data-vtb-id="${element.elementId}"]`;
}

export class FakeCdpPage implements CdpPageLike {
  private readonly pageState: MockPage;
  private readonly detachOnce: Set<string>;
  private readonly staleOnce: Set<string>;
  private readonly onDetach: ((page: MockPage) => void) | undefined;
  private readonly actionDelayMs: number;
  private handles = new Map<string, MockElement>();
  private handleSequence = 0;
  closed = false;
  pageScrollCount = 0;
  scrollIntoViewCount = 0;

  constructor(options: FakeCdpPageOptions = {}) {
    this.pageState = structuredClone(options.page ?? STANDARD_CONFORMANCE_PAGE);
    this.detachOnce = new Set(options.detachOnce ?? []);
    this.staleOnce = new Set(options.staleOnce ?? []);
    this.onDetach = options.onDetach;
    this.actionDelayMs = options.actionDelayMs ?? 0;
  }

  async extractInteractiveElements(options: {
    includeHidden: boolean;
  }): Promise<ExtractedCdpPage> {
    this.handleSequence += 1;
    const handles = new Map<string, MockElement>();
    const elements: ExtractedElement[] = [];
    for (const [index, element] of this.pageState.elements.entries()) {
      if (!options.includeHidden && !element.visible) {
        continue;
      }
      const handleId = `h_${this.handleSequence}_${index}`;
      handles.set(handleId, element);
      elements.push({
        elementId: element.elementId,
        handleId,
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
      });
    }
    this.handles = handles;
    return {
      url: this.pageState.url,
      title: this.pageState.title,
      viewport: { ...this.pageState.viewport },
      pageLanguage: "en",
      elements,
    };
  }

  async click(handleId: string): Promise<void> {
    await this.delay();
    const element = this.requireInteractable(handleId);
    this.setFocus(element.fingerprint);
    if (element.accessibleName === "Submit") {
      this.pageState.title = "Submitted";
    }
  }

  async typeText(handleId: string, text: string, clear: boolean): Promise<void> {
    await this.delay();
    const element = this.requireInteractable(handleId);
    if (element.role !== "textbox" && element.role !== "searchbox") {
      throw new Error("Element is not editable");
    }
    const next = clear ? text : `${element.value ?? ""}${text}`;
    element.value = next;
    element.text = next;
    this.setFocus(element.fingerprint);
  }

  async selectNative(handleId: string, value: string): Promise<void> {
    await this.delay();
    const element = this.requireInteractable(handleId);
    if (element.tagName.toLowerCase() !== "select") {
      throw new Error("Element is not a <select> element");
    }
    if (!element.options?.includes(value)) {
      throw new Error(`Unknown option ${value}`);
    }
    element.value = value;
    element.text = value;
    this.setFocus(element.fingerprint);
  }

  async focus(handleId: string): Promise<void> {
    await this.delay();
    const element = this.requireElement(handleId);
    this.setFocus(element.fingerprint);
  }

  get scrollY(): number {
    return this.pageState.scrollY;
  }

  async scrollIntoView(handleId: string): Promise<void> {
    await this.delay();
    const element = this.requireElement(handleId);
    this.scrollIntoViewCount += 1;
    const viewportHeight = this.pageState.viewport.height;
    const top = element.boundingBox.y;
    const bottom = top + element.boundingBox.height;
    if (top < this.pageState.scrollY) {
      this.pageState.scrollY = Math.max(0, top);
    } else if (bottom > this.pageState.scrollY + viewportHeight) {
      this.pageState.scrollY = Math.max(0, bottom - viewportHeight);
    }
    this.setFocus(element.fingerprint);
  }

  async scroll(direction: CdpScrollDirection, amount: number): Promise<void> {
    await this.delay();
    this.pageScrollCount += 1;
    if (direction === "down") {
      this.pageState.scrollY += amount;
    } else if (direction === "up") {
      this.pageState.scrollY = Math.max(0, this.pageState.scrollY - amount);
    } else if (direction === "right") {
      this.pageState.scrollX += amount;
    } else {
      this.pageState.scrollX = Math.max(0, this.pageState.scrollX - amount);
    }
  }

  async navigate(url: string): Promise<void> {
    await this.delay();
    if (!/^https?:\/\//.test(url)) {
      throw new Error(`Navigation failed: unsupported URL ${url}`);
    }
    this.pageState.url = url;
    this.pageState.title = url.includes("example.test/conformance")
      ? "Conformance Fixture"
      : `Navigated to ${url}`;
    this.pageState.scrollX = 0;
    this.pageState.scrollY = 0;
    this.handles = new Map();
  }

  async pageInfo(): Promise<CdpPageInfo> {
    return {
      url: this.pageState.url,
      title: this.pageState.title,
      viewport: { ...this.pageState.viewport },
    };
  }

  async screenshot(_options?: CdpScreenshotOptions): Promise<Uint8Array> {
    await this.delay();
    return Uint8Array.from(ONE_BY_ONE_PNG);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.handles = new Map();
  }

  private async delay(): Promise<void> {
    if (this.actionDelayMs <= 0) {
      return;
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, this.actionDelayMs);
    await promise;
  }

  private setFocus(fingerprint: string): void {
    for (const element of this.pageState.elements) {
      element.focused = element.fingerprint === fingerprint;
    }
  }

  private requireElement(handleId: string): MockElement {
    const element = this.handles.get(handleId);
    if (!element || !this.pageState.elements.includes(element)) {
      throw new Error("Stale element reference: element is not attached to the document");
    }
    const selector = selectorFor(element);
    if (this.consume(this.staleOnce, selector)) {
      throw new Error("Stale element reference: element is not attached to the document");
    }
    if (this.consume(this.detachOnce, selector)) {
      throw new Error("Element is not attached to the DOM");
    }
    return element;
  }

  private requireInteractable(handleId: string): MockElement {
    const element = this.requireElement(handleId);
    if (!element.visible || !element.enabled) {
      throw new Error(
        `Element ${selectorFor(element)} is not visible or enabled`,
      );
    }
    return element;
  }

  private consume(set: Set<string>, selector: string): boolean {
    if (!set.has(selector)) {
      return false;
    }
    set.delete(selector);
    this.onDetach?.(this.pageState);
    return true;
  }
}

export function createConformanceCdpPage(options: FakeCdpPageOptions = {}): FakeCdpPage {
  return new FakeCdpPage(options);
}
