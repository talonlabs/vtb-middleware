import type { LiveWebCategory, LiveWebChainStep, LiveWebExpect, LiveWebSetup, LiveWebTask } from "./types.js";

export function task(
  siteId: string,
  suffix: string,
  category: LiveWebCategory,
  gloss: string,
  utterance: string,
  expect: LiveWebExpect,
  extras: Partial<Pick<LiveWebTask, "partials" | "setup" | "safetySensitive" | "steps">> = {},
): LiveWebTask {
  return {
    id: `${siteId}:${suffix}`,
    siteId,
    category,
    gloss,
    utterance,
    partials: extras.partials ?? [],
    setup: extras.setup ?? "none",
    expect,
    safetySensitive: extras.safetySensitive ?? false,
    steps: extras.steps,
  };
}

export function chain(
  siteId: string,
  suffix: string,
  gloss: string,
  steps: LiveWebChainStep[],
  extras: Partial<Pick<LiveWebTask, "setup" | "safetySensitive">> = {},
): LiveWebTask {
  if (steps.length < 3) {
    throw new Error(`multi-turn chain ${siteId}:${suffix} needs at least 3 steps`);
  }
  const last = steps[steps.length - 1]!;
  return task(siteId, suffix, "multi-turn-chain", gloss, steps[0]!.utterance, last.expect, {
    setup: extras.setup ?? "none",
    safetySensitive: extras.safetySensitive ?? false,
    steps,
  });
}

export function asr(
  siteId: string,
  suffix: string,
  gloss: string,
  utterance: string,
  expect: LiveWebExpect,
  extras: Partial<Pick<LiveWebTask, "setup" | "safetySensitive">> = {},
): LiveWebTask {
  return task(siteId, suffix, "asr-noise", gloss, utterance, expect, extras);
}
