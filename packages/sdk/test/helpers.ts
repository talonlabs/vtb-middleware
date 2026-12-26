import { MockBrowserAdapter, type BrowserAdapter } from "@talonlabs/adapter-spi";
import { createVoiceBrowser, type VoiceBrowser } from "../src/index.ts";
import { DEFAULT_SDK_PAGE } from "../src/default-page.ts";

export const ZH_CLICK_SUBMIT = "\u70b9\u51fb\u63d0\u4ea4";
export const ZH_CLICK_DELETE = "\u70b9\u51fb\u5220\u9664";
export const ZH_CONFIRM = "\u786e\u8ba4";
export const ZH_CANCEL = "\u53d6\u6d88";
export const MIXED_CLICK_SUBMIT = "\u70b9\u4e00\u4e0b Submit";
export const MIXED_TYPE_EMAIL = "\u5728 Email \u6846\u91cc\u8f93\u5165 hello";
export const ZH_REPAIR_SECOND = "\u4e0d\u662f\u8fd9\u4e2a\uff0c\u70b9\u7b2c\u4e8c\u4e2a";
export const ZH_CLICK_SECOND_SAVE = "\u70b9\u51fb\u7b2c\u4e8c\u4e2a\u4fdd\u5b58";
export const ZH_SCROLL_DOWN = "\u5411\u4e0b\u6eda\u52a8";
export const ZH_SCREENSHOT = "\u622a\u56fe";
export const ZH_SELECT_COUNTRY = "\u5728 Country \u91cc\u9009\u62e9 CN";
export const ZH_OPEN_URL = "\u6253\u5f00 https://example.test/next";
export const ZH_GO_BACK = "\u8fd4\u56de";
export const MIXED_CLICK_DELETE = "\u70b9\u4e00\u4e0b Delete";
export const MIXED_SCROLL_DOWN = "\u5411\u4e0b scroll";
export const MIXED_SCREENSHOT = "\u622a\u4e00\u5f20 screenshot";
export const MIXED_SELECT_COUNTRY = "\u9009\u62e9 Country \u4e3a CN";
export const MIXED_NAVIGATE = "\u6253\u5f00 https://example.test/mixed";

export async function createMockBrowser(
  options: { executeDelayMs?: number; sessionId?: string } = {},
): Promise<VoiceBrowser> {
  return createVoiceBrowser({
    adapter: "mock",
    sessionId: options.sessionId ?? "sess_sdk_test",
    mock: {
      page: structuredClone(DEFAULT_SDK_PAGE),
      executeDelayMs: options.executeDelayMs,
    },
  });
}

export function spyExecute(adapter: BrowserAdapter) {
  const calls: unknown[] = [];
  const original = adapter.executeAction.bind(adapter);
  adapter.executeAction = async (action, options) => {
    calls.push(action);
    return original(action, options);
  };
  return calls;
}

export async function waitForState(
  browser: VoiceBrowser,
  states: string[],
  timeoutMs = 2_000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (states.includes(browser.getState())) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for state ${states.join("|")}, last=${browser.getState()}`);
}

export function createCustomMockAdapter(executeDelayMs = 0): MockBrowserAdapter {
  return new MockBrowserAdapter({
    page: structuredClone(DEFAULT_SDK_PAGE),
    executeDelayMs,
  });
}
