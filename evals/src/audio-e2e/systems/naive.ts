import { parseSpaNaiveCommand, runSpaNaiveTask } from "../../spa-stress/systems/naive.js";
import type { SpaStressPage } from "../../spa-stress/page-state.js";
import type { SpaStressTask } from "../../spa-stress/types.js";
import { executeLiveNaiveUtterance } from "../../live-web/systems/naive.js";
import type { LiveWebPage } from "../../live-web/page-state.js";

/**
 * Naive baseline: take the real Whisper transcript and apply exact/substring
 * DOM actions without VTB normalization/matching.
 */
export async function runAudioNaiveOnSpa(
  page: SpaStressPage,
  transcript: string,
  partials: readonly string[] = [],
): Promise<void> {
  for (const partial of partials) {
    try {
      await runSpaNaiveTask(page, {
        id: "audio-naive-partial",
        pageId: "audio",
        split: "core",
        category: "clean-en",
        mechanic: "standard-html",
        utterance: partial,
        partials: [],
        followUp: "none",
        setup: "none",
        expect: {},
        safetySensitive: false,
      } satisfies SpaStressTask);
    } catch {
      // Naive baseline still continues after partial failures.
    }
  }
  const task: SpaStressTask = {
    id: "audio-naive-final",
    pageId: "audio",
    split: "core",
    category: "clean-en",
    mechanic: "standard-html",
    utterance: transcript,
    partials: [],
    followUp: "none",
    setup: "none",
    expect: {},
    safetySensitive: false,
  };
  await runSpaNaiveTask(page, task);
}

export async function runAudioNaiveOnLive(
  page: LiveWebPage,
  transcript: string,
  partials: readonly string[] = [],
): Promise<void> {
  for (const partial of partials) {
    try {
      await executeLiveNaiveUtterance(page, partial);
    } catch {
      // Ignore partial failures for the naive baseline.
    }
  }
  try {
    await executeLiveNaiveUtterance(page, transcript);
  } catch {
    // Exact/substring miss is graded as failure.
  }
}

export { parseSpaNaiveCommand };
