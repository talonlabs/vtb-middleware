import { createVoiceBrowser, type VoiceBrowser } from "@talonlabs/sdk";
import type { BenchmarkTask } from "../types.js";
import type { BenchmarkPage } from "../page-state.js";

export async function createVtbSession(page: BenchmarkPage): Promise<VoiceBrowser> {
  return createVoiceBrowser({
    adapter: "playwright",
    sessionId: `sess_bench_${Math.random().toString(16).slice(2)}`,
    playwright: { page: page as never },
    autoConnect: true,
  });
}

async function applyFollowUp(browser: VoiceBrowser, task: BenchmarkTask): Promise<void> {
  if (browser.getState() !== "awaiting_confirmation") {
    return;
  }
  if (task.followUp === "confirm") {
    await browser.confirm();
    return;
  }
  if (task.followUp === "cancel") {
    await browser.cancel();
  }
}

export async function runVtbTask(
  browser: VoiceBrowser,
  task: BenchmarkTask,
  afterPartials?: () => Promise<void>,
): Promise<void> {
  if (task.partials.length > 0) {
    const stream = browser.createStream();
    for (const partial of task.partials) {
      await stream.pushPartial(partial);
    }
    if (afterPartials) {
      await afterPartials();
    }
    await stream.pushFinal(task.utterance);
    await stream.close();
    await applyFollowUp(browser, task);
    return;
  }

  await browser.speak(task.utterance);
  await applyFollowUp(browser, task);
}

export async function settleVtbSession(browser: VoiceBrowser): Promise<void> {
  if (browser.getState() === "awaiting_confirmation") {
    await browser.cancel();
  }
}
