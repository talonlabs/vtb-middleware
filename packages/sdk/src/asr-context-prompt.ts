import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";

const MAX_PROMPT_CHARS = 540;
const MAX_LABELS = 36;

const BILINGUAL_ACTION_HINT =
  "Voice UI commands: click, open, type, enter, select, choose, turn on, switch, refresh, " +
  "\u70b9\u51fb, \u9ede\u64ca, \u6253\u5f00, \u8f93\u5165, \u8f38\u5165, \u9009\u62e9, \u5f00\u542f, \u958b\u555f." +
  " \u5207\u5230, \u5207\u6362\u5230, \u52fe\u9009, \u52fe\u9078, \u53d6\u6d88\u52fe\u9009, \u5e2e\u6211, \u5728...\u91cc\u8f93\u5165.";

function elementLabel(element: InteractiveElement): string | null {
  if (!element.visible || !element.enabled) {
    return null;
  }
  const raw =
    element.accessibleName.trim() ||
    element.text.trim() ||
    (typeof element.attributes?.["aria-label"] === "string"
      ? element.attributes["aria-label"].trim()
      : "") ||
    (typeof element.attributes?.placeholder === "string"
      ? element.attributes.placeholder.trim()
      : "");
  if (raw.length === 0 || raw.length > 64) {
    return null;
  }
  // Drop pure numeric counters / badge-only noise.
  if (/^\d+$/.test(raw)) {
    return null;
  }
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * Build a concise Whisper-style initial_prompt from visible interactive labels
 * plus bilingual action verbs. Bounded so it stays within common provider limits.
 */
export function buildDomAsrContextPrompt(snapshot: DOMSnapshot | null | undefined): string {
  if (!snapshot) {
    return BILINGUAL_ACTION_HINT;
  }

  const seen = new Set<string>();
  const labels: string[] = [];
  for (const element of snapshot.elements) {
    const label = elementLabel(element);
    if (!label) {
      continue;
    }
    const key = label.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    labels.push(label);
    if (labels.length >= MAX_LABELS) {
      break;
    }
  }

  const vocabulary = labels.length > 0 ? `On-screen controls: ${labels.join(", ")}.` : "";
  const combined = [BILINGUAL_ACTION_HINT, vocabulary].filter(Boolean).join(" ");
  if (combined.length <= MAX_PROMPT_CHARS) {
    return combined;
  }
  return `${combined.slice(0, MAX_PROMPT_CHARS - 1).trim()}…`;
}

const FALLBACK_CHINESE_EXAMPLES =
  "\u5e2e\u6211\u6253\u5f00\u9875\u9762\u3002\u5207\u5230\u4e0b\u4e00\u4e2a\u6807\u7b7e\u3002\u52fe\u9009\u8fd9\u4e2a\u9009\u9879\u3002\u5728\u641c\u7d22\u6846\u91cc\u8f93\u5165\u5185\u5bb9\u3002\u5e2e\u6211 select an option.";

/** Natural bilingual examples used when retrying an unrecognized transcript. */
export function buildBilingualFallbackPrompt(
  primaryPrompt: string | undefined,
  language?: string,
): string | undefined {
  if (language !== "zh") {
    return primaryPrompt;
  }
  const marker = "On-screen controls:";
  const index = primaryPrompt?.indexOf(marker) ?? -1;
  if (primaryPrompt && index >= 0) {
    return FALLBACK_CHINESE_EXAMPLES + " " + primaryPrompt.slice(index);
  }
  if (primaryPrompt && primaryPrompt !== BILINGUAL_ACTION_HINT) {
    return primaryPrompt;
  }
  return FALLBACK_CHINESE_EXAMPLES;
}

/** Detect a retry that merely repeats one of the example prompt sentences. */
export function isFallbackPromptEcho(transcript: string): boolean {
  const normalize = (value: string): string =>
    value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const normalized = normalize(transcript);
  if (!normalized) {
    return false;
  }
  return FALLBACK_CHINESE_EXAMPLES.split("\u3002")
    .map((example) => normalize(example))
    .some((example) => example.length > 0 && example === normalized);
}

export function supportsAsrContextPrompt(
  provider: { setContextPrompt?: (prompt: string) => void; updateContext?: (ctx: { prompt?: string }) => void },
): boolean {
  return typeof provider.setContextPrompt === "function" || typeof provider.updateContext === "function";
}

export function applyAsrContextPrompt(
  provider: {
    setContextPrompt?: (prompt: string) => void;
    updateContext?: (ctx: { prompt?: string; language?: string | null }) => void;
  },
  prompt: string,
): void {
  if (typeof provider.setContextPrompt === "function") {
    provider.setContextPrompt(prompt);
    return;
  }
  provider.updateContext?.({ prompt });
}
