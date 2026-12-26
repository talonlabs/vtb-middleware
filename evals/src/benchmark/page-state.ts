import type { CorpusPage, DomState } from "./types.js";

export interface BenchmarkLocator {
  click(options?: { timeout?: number }): Promise<void>;
  fill?(value: string, options?: { timeout?: number }): Promise<void>;
  selectOption?(value: string, options?: { timeout?: number }): Promise<unknown>;
  scrollIntoViewIfNeeded?(options?: { timeout?: number }): Promise<void>;
  count(): Promise<number>;
  nth(index: number): BenchmarkLocator;
  first(): BenchmarkLocator;
}

export interface BenchmarkPage {
  goto?(url: string): Promise<unknown>;
  setContent(html: string): Promise<void>;
  evaluate<T, A = unknown>(pageFunction: ((arg: A) => T | Promise<T>) | string, arg?: A): Promise<T>;
  locator(selector: string): BenchmarkLocator & {
    fill(value: string, options?: { timeout?: number }): Promise<void>;
    selectOption(value: string, options?: { timeout?: number }): Promise<unknown>;
  };
  getByRole(role: string, options?: { name?: string | RegExp }): BenchmarkLocator;
  getByText(text: string | RegExp, options?: { exact?: boolean }): BenchmarkLocator;
  getByLabel(text: string | RegExp, options?: { exact?: boolean }): BenchmarkLocator;
}

export async function resetPage(page: BenchmarkPage, corpusPage: CorpusPage): Promise<void> {
  if (page.goto) {
    await page.goto("about:blank");
  }
  await page.setContent(corpusPage.html);
}

export async function readDomState(page: BenchmarkPage, corpusPage: CorpusPage): Promise<DomState> {
  const payload = {
    inputs: corpusPage.inputs.map((input) => input.id),
    selects: corpusPage.selects.map((select) => select.id),
    buttons: corpusPage.buttons.map((button) => button.id),
  };
  return page.evaluate((spec) => {
    const root = globalThis as unknown as {
      document: {
        body: { dataset: { lastAction?: string } };
        getElementById(id: string): {
          value?: string;
          getAttribute(name: string): string | null;
          getBoundingClientRect(): { top: number; bottom: number; height: number };
        } | null;
      };
      window: { innerHeight: number; scrollY: number };
    };
    const fields: Record<string, string> = {};
    const selects: Record<string, string> = {};
    const deleted: Record<string, boolean> = {};
    const visible: Record<string, boolean> = {};
    for (const id of spec.inputs) {
      fields[id] = root.document.getElementById(id)?.value ?? "";
    }
    for (const id of spec.selects) {
      selects[id] = root.document.getElementById(id)?.value ?? "";
    }
    for (const id of spec.buttons) {
      const element = root.document.getElementById(id);
      deleted[id] = element?.getAttribute("data-deleted") === "true";
      if (!element) {
        visible[id] = false;
        continue;
      }
      const box = element.getBoundingClientRect();
      visible[id] = box.bottom > 0 && box.top < root.window.innerHeight && box.height > 0;
    }
    return {
      lastAction: root.document.body.dataset.lastAction ?? "",
      fields,
      selects,
      deleted,
      visible,
      scrollY: root.window.scrollY,
    };
  }, payload);
}
