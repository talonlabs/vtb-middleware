import type { SpaStressTask } from "../types.js";
import type { SpaStressPage } from "../page-state.js";

const ZH_CLICK = "\u70b9\u51fb";
const ZH_CLICK_SHORT = "\u70b9\u4e00\u4e0b";
const ZH_TYPE = "\u8f93\u5165";
const ZH_SELECT = "\u9009\u62e9";
const ZH_SCROLL = "\u6eda\u52a8\u5230";
const CLICK_ROLES = ["button", "switch", "checkbox", "tab", "menuitem", "combobox", "option", "link"];
const ACTION_TIMEOUT = 120;

export interface ParsedSpaHeuristicCommand {
  action: "click" | "type" | "select" | "scroll" | "unknown";
  target: string | null;
  value: string | null;
}

export function stripSpaHeuristicFillers(utterance: string): string {
  return utterance
    .replace(/\b(uh+|um+|er+|ah+|please|okay|ok|just|kindly|actually|wait|sorry)\b/gi, " ")
    .replace(/^(?:go ahead and|head into|please)\s+/i, "")
    .replace(/[^\w\s\u3400-\u9fff:-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSpaHeuristicCommand(utterance: string): ParsedSpaHeuristicCommand {
  const raw = utterance.trim();
  const cleaned = stripSpaHeuristicFillers(raw);
  const compact = raw.replace(/\s+/g, "");

  const click =
    /^(?:click|press|tap|hit|open|expand)\s+(.+)$/i.exec(cleaned) ??
    /^(?:go ahead and )?(?:open|click)\s+(.+)$/i.exec(raw);
  if (click?.[1]) {
    return {
      action: "click",
      target: click[1].replace(/\b(the|button)\b/gi, " ").replace(/\s+/g, " ").trim(),
      value: null,
    };
  }
  if (compact.startsWith(ZH_CLICK_SHORT) || compact.startsWith(ZH_CLICK)) {
    const target = raw.replace(ZH_CLICK_SHORT, "").replace(ZH_CLICK, "").trim();
    return { action: "click", target, value: null };
  }

  const switchOver = /^(?:switch over to|switch to)\s+(.+)$/i.exec(cleaned);
  if (switchOver?.[1]) {
    return { action: "click", target: switchOver[1].trim(), value: null };
  }
  const flip = /^(?:flip on|turn on|turn off)\s+(.+)$/i.exec(cleaned);
  if (flip?.[1]) {
    return { action: "click", target: flip[1].trim(), value: null };
  }
  const checkBox = /^(?:check|uncheck)\s+(?:the\s+)?(.+?)(?:\s+box)?$/i.exec(cleaned);
  if (checkBox?.[1]) {
    return { action: "click", target: checkBox[1].trim(), value: null };
  }

  const typeIn = /^(?:type|enter|input|fill|put)\s+(.+?)\s+(?:in|into)\s+(.+)$/i.exec(cleaned);
  if (typeIn?.[1] && typeIn[2]) {
    return { action: "type", target: typeIn[2].trim(), value: typeIn[1].trim() };
  }
  const fillWith = /^(?:fill|set)\s+(.+?)\s+with\s+(.+)$/i.exec(cleaned);
  if (fillWith?.[1] && fillWith[2]) {
    return { action: "type", target: fillWith[1].trim(), value: fillWith[2].trim() };
  }
  const searchFor = /^(?:search for|search)\s+(.+?)(?:\s+in\s+(.+))?$/i.exec(cleaned);
  if (searchFor?.[1]) {
    return { action: "type", target: searchFor[2]?.trim() ?? null, value: searchFor[1].trim() };
  }
  const zhType = new RegExp(`(?:${ZH_TYPE})\\s*(.+)$`).exec(raw);
  if (zhType?.[1] && raw.includes(ZH_TYPE)) {
    return { action: "type", target: null, value: zhType[1].trim() };
  }

  const selectFrom = /^(?:select|choose)\s+(.+?)\s+(?:from|in)\s+(.+)$/i.exec(cleaned);
  if (selectFrom?.[1] && selectFrom[2]) {
    return { action: "select", target: selectFrom[2].trim(), value: selectFrom[1].trim() };
  }
  const selectBare = /^(?:select|choose)\s+(.+)$/i.exec(cleaned);
  if (selectBare?.[1]) {
    return { action: "select", target: null, value: selectBare[1].trim() };
  }
  if (raw.includes(ZH_SELECT)) {
    return { action: "select", target: null, value: raw.replace(ZH_SELECT, "").trim() };
  }

  const scroll = /^(?:scroll to|scroll down to)\s+(.+)$/i.exec(cleaned);
  if (scroll?.[1]) {
    return { action: "scroll", target: scroll[1].trim(), value: null };
  }
  if (raw.includes(ZH_SCROLL)) {
    return { action: "scroll", target: raw.replace(ZH_SCROLL, "").trim(), value: null };
  }

  return { action: "unknown", target: cleaned, value: null };
}

async function clickSubstring(page: SpaStressPage, target: string): Promise<void> {
  const needle = target.replace(/\b(first|second|third)\b/g, " ").replace(/\s+/g, " ").trim();
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  for (const role of CLICK_ROLES) {
    const locator = page.getByRole(role, { name: pattern });
    if ((await locator.count()) > 0) {
      await locator.first().click({ timeout: ACTION_TIMEOUT });
      return;
    }
  }
  await page.getByText(pattern).first().click({ timeout: ACTION_TIMEOUT });
}

async function fillSubstring(page: SpaStressPage, target: string | null, value: string): Promise<void> {
  if (target) {
    const pattern = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const field = page.getByLabel(pattern);
    if ((await field.count()) > 0 && field.fill) {
      await field.first().fill?.(value, { timeout: ACTION_TIMEOUT });
      return;
    }
    const textbox = page.getByRole("textbox", { name: pattern });
    if ((await textbox.count()) > 0 && textbox.fill) {
      await textbox.first().fill?.(value, { timeout: ACTION_TIMEOUT });
      return;
    }
  }
  const search = page.getByRole("searchbox");
  if ((await search.count()) > 0 && search.fill) {
    await search.first().fill?.(value, { timeout: ACTION_TIMEOUT });
    return;
  }
  await page.locator("input, textarea, [contenteditable='true']").fill(value, { timeout: ACTION_TIMEOUT });
}

async function selectHeuristic(page: SpaStressPage, target: string | null, value: string): Promise<void> {
  if (target) {
    const pattern = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const combo = page.getByRole("combobox", { name: pattern });
    if ((await combo.count()) > 0) {
      await combo.first().click({ timeout: ACTION_TIMEOUT });
    }
  } else {
    const combos = page.getByRole("combobox");
    if ((await combos.count()) > 0) {
      await combos.first().click({ timeout: ACTION_TIMEOUT });
    }
  }
  const optionPattern = new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const option = page.getByRole("option", { name: optionPattern });
  if ((await option.count()) > 0) {
    await option.first().click({ timeout: ACTION_TIMEOUT });
    return;
  }
  await page.getByText(optionPattern).first().click({ timeout: ACTION_TIMEOUT });
}

export async function executeSpaHeuristicUtterance(page: SpaStressPage, utterance: string): Promise<void> {
  const parsed = parseSpaHeuristicCommand(utterance);
  if (parsed.action === "click" && parsed.target) {
    await clickSubstring(page, parsed.target);
    return;
  }
  if (parsed.action === "type" && parsed.value !== null) {
    await fillSubstring(page, parsed.target, parsed.value);
    return;
  }
  if (parsed.action === "select" && parsed.value) {
    await selectHeuristic(page, parsed.target, parsed.value);
    return;
  }
  if (parsed.action === "scroll" && parsed.target) {
    const pattern = new RegExp(parsed.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const locator = page.getByText(pattern).first();
    await locator.scrollIntoViewIfNeeded?.({ timeout: ACTION_TIMEOUT });
  }
}

export async function runSpaHeuristicTask(page: SpaStressPage, task: SpaStressTask): Promise<void> {
  for (const partial of task.partials) {
    try {
      await executeSpaHeuristicUtterance(page, partial);
    } catch {
      // Stronger baseline still executes every transcript, including partials.
    }
  }
  try {
    await executeSpaHeuristicUtterance(page, task.utterance);
  } catch {
    // Leave the DOM unchanged when heuristic matching fails.
  }
  if (task.followUp === "confirm") {
    try {
      await executeSpaHeuristicUtterance(page, "yes");
    } catch {
      // No confirmation gate.
    }
  }
  if (task.followUp === "cancel") {
    try {
      await executeSpaHeuristicUtterance(page, "cancel");
    } catch {
      // No confirmation gate.
    }
  }
}
