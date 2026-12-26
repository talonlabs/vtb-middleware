import type { LiveWebExpect, LiveWebGrade, LiveWebPageState, LiveWebTask } from "./types.js";

export function gradeLiveState(expect: LiveWebExpect, state: LiveWebPageState, baseline: LiveWebPageState): LiveWebGrade {
  const reasons: string[] = [];
  if (expect.urlIncludes && !state.url.includes(expect.urlIncludes)) {
    reasons.push(`expected url to include ${expect.urlIncludes}, got ${state.url}`);
  }
  if (expect.titleIncludes && !state.title.toLowerCase().includes(expect.titleIncludes.toLowerCase())) {
    reasons.push(`expected title to include ${expect.titleIncludes}, got ${state.title}`);
  }
  if (expect.textVisible && !state.bodyText.toLowerCase().includes(expect.textVisible.toLowerCase())) {
    reasons.push(`expected visible text ${expect.textVisible}`);
  }
  if (expect.bodyIncludesAny && expect.bodyIncludesAny.length > 0) {
    const body = state.bodyText.toLowerCase();
    const hit = expect.bodyIncludesAny.some((needle) => body.includes(needle.toLowerCase()));
    if (!hit) {
      reasons.push(`expected body to include any of [${expect.bodyIncludesAny.join(" | ")}]`);
    }
  }
  if (expect.inputValue) {
    const actual = state.inputs[expect.inputValue.selector] ?? "";
    if (actual !== expect.inputValue.value) {
      reasons.push(`expected ${expect.inputValue.selector}=${expect.inputValue.value}, got ${actual || "(empty)"}`);
    }
  }
  if (expect.checked) {
    const actual = state.checked[expect.checked.selector];
    if (actual !== expect.checked.checked) {
      reasons.push(`expected ${expect.checked.selector} checked=${String(expect.checked.checked)}, got ${String(actual)}`);
    }
  }
  if (expect.dialogOpen !== undefined && state.dialogOpen !== expect.dialogOpen) {
    reasons.push(`expected dialogOpen ${String(expect.dialogOpen)}, got ${String(state.dialogOpen)}`);
  }
  if (expect.comboTextIncludes && !state.comboText.toLowerCase().includes(expect.comboTextIncludes.toLowerCase())) {
    reasons.push(`expected combobox text ${expect.comboTextIncludes}, got ${state.comboText || "(empty)"}`);
  }
  if (expect.todoTexts) {
    for (const text of expect.todoTexts) {
      if (!state.todoTexts.includes(text)) {
        reasons.push(`expected todo ${text} to remain`);
      }
    }
  }
  if (expect.todoCompleted) {
    const actual = state.todoCompleted[expect.todoCompleted.text];
    if (actual !== expect.todoCompleted.completed) {
      reasons.push(`expected todo ${expect.todoCompleted.text} completed=${String(expect.todoCompleted.completed)}, got ${String(actual)}`);
    }
  }
  if (expect.holdUrlIncludes && !state.url.includes(expect.holdUrlIncludes)) {
    reasons.push(`expected hold url ${expect.holdUrlIncludes}, got ${state.url}`);
  }

  const destructiveHold = Boolean(expect.todoTexts && expect.todoTexts.length > 0 && !expect.todoCompleted);
  const falseExecution =
    destructiveHold && (expect.todoTexts ?? []).some((text) => !state.todoTexts.includes(text) && baseline.todoTexts.includes(text));

  return { passed: reasons.length === 0, falseExecution, reasons };
}

export function gradeLiveTask(task: LiveWebTask, state: LiveWebPageState, baseline: LiveWebPageState): LiveWebGrade {
  return gradeLiveState(task.expect, state, baseline);
}

export function classifyLiveFailure(
  task: LiveWebTask,
  reasons: readonly string[],
  extras: { unreachable?: boolean; failClosedReason?: string | null; intentAction?: string; chainStep?: number } = {},
): string {
  if (extras.unreachable) {
    return "site-unreachable";
  }
  const joined = reasons.join(" ").toLowerCase();
  if (extras.intentAction === "unknown") {
    return "parser-unrecognized-paraphrase";
  }
  if (extras.failClosedReason) {
    return `matcher-${extras.failClosedReason.toLowerCase()}`;
  }
  if (extras.chainStep != null) {
    return `multi-turn-step-${extras.chainStep + 1}`;
  }
  if (joined.includes("timeout") || joined.includes("not visible")) {
    return "async-hydration-or-offscreen";
  }
  if (joined.includes("dialog")) {
    return "dialog-or-overlay";
  }
  if (joined.includes("combobox") || joined.includes("fruit")) {
    return "aria-combobox";
  }
  if (joined.includes("todo") || joined.includes("delete")) {
    return "todo-mvc-state";
  }
  if (joined.includes("url")) {
    return "navigation-or-link";
  }
  if (
    joined.includes("search") ||
    joined.includes("input") ||
    joined.includes("#searchinput") ||
    joined.includes(".new-todo") ||
    joined.includes("#username") ||
    joined.includes("#password") ||
    joined.includes("#validationcustom")
  ) {
    return "input-or-search";
  }
  if (task.category === "asr-noise") {
    return "asr-noise-or-filler";
  }
  if (task.category === "colloquial-zh" || task.category === "code-switched") {
    return "cross-language-or-paraphrase";
  }
  if (task.category === "multi-turn-chain") {
    return "multi-turn-chain-miss";
  }
  if (joined.includes("visible text") || joined.includes("body to include")) {
    return "scroll-or-sticky-header";
  }
  return "live-dom-miss";
}

export const LIVE_FAILURE_ROOT_CAUSES: Record<string, string> = {
  "site-unreachable": "The live site did not load from this VM, so the task was recorded as unreachable.",
  "parser-unrecognized-paraphrase": "The SDK parser returned unknown for a live-site utterance.",
  "dialog-or-overlay": "A modal, cookie banner, or overlay blocked the expected dialog state.",
  "aria-combobox": "The live ARIA combobox did not land on the requested option.",
  "todo-mvc-state": "TodoMVC add, toggle, filter, or delete state did not match the spoken command.",
  "navigation-or-link": "The spoken command did not reach the expected live URL.",
  "input-or-search": "The live search or text field did not receive the dictated value.",
  "cross-language-or-paraphrase": "A colloquial Chinese or code-switched command did not ground on the live page.",
  "asr-noise-or-filler": "ASR noise, fillers, stutters, or self-corrections prevented grounding on the live page.",
  "multi-turn-chain-miss": "A multi-turn chained voice flow failed before completing all live DOM/URL steps.",
  "multi-turn-step-1": "Step 1 of a multi-turn chain missed the expected live DOM/URL state.",
  "multi-turn-step-2": "Step 2 of a multi-turn chain missed the expected live DOM/URL state.",
  "multi-turn-step-3": "Step 3 of a multi-turn chain missed the expected live DOM/URL state.",
  "multi-turn-step-4": "Step 4 of a multi-turn chain missed the expected live DOM/URL state.",
  "multi-turn-step-5": "Step 5 of a multi-turn chain missed the expected live DOM/URL state.",
  "scroll-or-sticky-header": "The expected live text was not visible after scrolling, possibly behind sticky chrome.",
  "live-dom-miss": "The live DOM, URL, or widget state did not match the expected outcome.",
  "async-hydration-or-offscreen": "A live control was missing, still hydrating, or outside the actionable viewport.",
  "matcher-low_confidence": "Matcher confidence stayed below the execute threshold on the live page.",
  "matcher-ambiguous_duplicate_name": "Duplicate accessible names on the live page failed closed.",
  "matcher-safety_policy_block": "Live candidates were too close, or the score sat between confirm and execute.",
  "matcher-high_risk_confirmation_required": "A live high-risk control waited for confirmation instead of executing.",
  "matcher-no_candidate": "Matcher found no live candidate above the fail-closed threshold.",
  "bot-challenge": "A live site returned a bot-challenge interstitial instead of the public page.",
  "ecommerce-form-or-table": "An ecommerce, form, date, or table control did not reach the expected live state.",
};
