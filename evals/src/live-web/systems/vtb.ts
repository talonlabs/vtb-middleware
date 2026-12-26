import { createVoiceBrowser, type VoiceBrowser, type VoiceTurnResult } from "@talonlabs/sdk";
import type { LiveWebPage } from "../page-state.js";

export async function createLiveVtbSession(page: LiveWebPage): Promise<VoiceBrowser> {
  return createVoiceBrowser({
    adapter: "playwright",
    sessionId: `sess_live_${Math.random().toString(16).slice(2)}`,
    playwright: { page: page as never },
    autoConnect: true,
  });
}

export async function runLiveVtbTask(
  browser: VoiceBrowser,
  utterance: string,
  partials: readonly string[],
  afterPartials?: () => Promise<void>,
): Promise<VoiceTurnResult | null> {
  if (partials.length > 0) {
    const stream = browser.createStream();
    for (const partial of partials) {
      await stream.pushPartial(partial);
    }
    if (afterPartials) {
      await afterPartials();
    }
    const finalResult = await stream.pushFinal(utterance);
    await stream.close();
    return finalResult;
  }
  return browser.speak(utterance);
}

export async function settleLiveVtbSession(browser: VoiceBrowser): Promise<void> {
  if (browser.getState() === "awaiting_confirmation") {
    await browser.cancel();
  }
}
