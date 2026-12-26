import type { SpaDomState, SpaPage, SpaTaskSetup } from "./types.js";

export interface SpaStressLocator {
  click(options?: { timeout?: number }): Promise<void>;
  fill?(value: string, options?: { timeout?: number }): Promise<void>;
  selectOption?(value: string, options?: { timeout?: number }): Promise<unknown>;
  scrollIntoViewIfNeeded?(options?: { timeout?: number }): Promise<void>;
  count(): Promise<number>;
  nth(index: number): SpaStressLocator;
  first(): SpaStressLocator;
}

export interface SpaStressPage {
  goto?(url: string): Promise<unknown>;
  setContent(html: string): Promise<void>;
  evaluate<T, A = unknown>(pageFunction: ((arg: A) => T | Promise<T>) | string, arg?: A): Promise<T>;
  locator(selector: string): SpaStressLocator & {
    fill(value: string, options?: { timeout?: number }): Promise<void>;
    selectOption(value: string, options?: { timeout?: number }): Promise<unknown>;
  };
  getByRole(role: string, options?: { name?: string | RegExp }): SpaStressLocator;
  getByText(text: string | RegExp, options?: { exact?: boolean }): SpaStressLocator;
  getByLabel(text: string | RegExp, options?: { exact?: boolean }): SpaStressLocator;
  waitForTimeout?(ms: number): Promise<void>;
}

export async function loadSpaPage(page: SpaStressPage, spaPage: SpaPage): Promise<void> {
  if (page.goto) {
    await page.goto("about:blank");
  }
  await page.setContent(spaPage.html);
}

export async function resetSpaPage(page: SpaStressPage): Promise<void> {
  await page.evaluate(() => {
    const root = globalThis as unknown as { window: { __resetSpa?: () => void } };
    root.window.__resetSpa?.();
  });
}

export async function setupSpaPage(page: SpaStressPage, setup: SpaTaskSetup): Promise<void> {
  if (setup === "none") {
    return;
  }
  await page.evaluate((kind) => {
    const root = globalThis as unknown as { window: { __spaSetup?: (value: string) => void } };
    root.window.__spaSetup?.(kind);
  }, setup);
}

export async function readSpaState(page: SpaStressPage): Promise<SpaDomState> {
  return page.evaluate(() => {
    const root = globalThis as unknown as { window: { __readSpaState?: () => SpaDomState } };
    if (!root.window.__readSpaState) {
      throw new Error("SPA state reader is missing");
    }
    return root.window.__readSpaState();
  });
}

export async function waitForSpaAsync(page: SpaStressPage): Promise<void> {
  if (page.waitForTimeout) {
    await page.waitForTimeout(40);
    return;
  }
  await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
}
