import { createVoiceBrowser, type VoiceBrowser, type VoiceTurnResult } from "@talonlabs/sdk";
import type { SpaStressPage } from "../page-state.js";
import type { SpaStressTask, SpaTurnTrace } from "../types.js";

export async function createSpaVtbSession(page: SpaStressPage): Promise<VoiceBrowser> {
  return createVoiceBrowser({
    adapter: "playwright",
    sessionId: `sess_spa_${Math.random().toString(16).slice(2)}`,
    playwright: { page: page as never },
    autoConnect: true,
  });
}

function traceFrom(result: VoiceTurnResult | null): SpaTurnTrace {
  return {
    intentAction: result?.intent?.action,
    failClosedReason: result?.envelope?.failClosedReason ?? null,
    confirmationRequired: result?.confirmationRequired,
  };
}

async function applyFollowUp(browser: VoiceBrowser, task: SpaStressTask): Promise<VoiceTurnResult | null> {
  if (browser.getState() !== "awaiting_confirmation") {
    return null;
  }
  if (task.followUp === "confirm") {
    return browser.confirm();
  }
  if (task.followUp === "cancel") {
    return browser.cancel();
  }
  return null;
}

export async function runSpaVtbTask(
  browser: VoiceBrowser,
  task: SpaStressTask,
  afterPartials?: () => Promise<void>,
): Promise<SpaTurnTrace> {
  if (task.partials.length > 0) {
    const stream = browser.createStream();
    for (const partial of task.partials) {
      await stream.pushPartial(partial);
    }
    if (afterPartials) {
      await afterPartials();
    }
    const finalResult = await stream.pushFinal(task.utterance);
    await stream.close();
    const follow = await applyFollowUp(browser, task);
    return traceFrom(follow ?? finalResult);
  }

  const spoken = await browser.speak(task.utterance);
  const follow = await applyFollowUp(browser, task);
  return traceFrom(follow ?? spoken);
}

export async function settleSpaVtbSession(browser: VoiceBrowser): Promise<void> {
  if (browser.getState() === "awaiting_confirmation") {
    await browser.cancel();
  }
}
