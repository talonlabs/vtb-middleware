import type { BenchmarkTask } from "../types.js";
import type { BenchmarkPage } from "../page-state.js";

const ZH_CLICK = "\u70b9\u51fb";
const ZH_CLICK_SHORT = "\u70b9\u4e00\u4e0b";
const ZH_TYPE = "\u8f93\u5165";
const ZH_SELECT = "\u9009\u62e9";
const ZH_SCROLL = "\u6eda\u52a8\u5230";

export interface ParsedHeuristicCommand {
  action: "click" | "type" | "select" | "scroll" | "unknown";
  target: string | null;
  value: string | null;
}

export function stripHeuristicFillers(utterance: string): string {
  return utterance
    .replace(/\b(uh+|um+|er+|ah+|please|okay|ok|just|kindly)\b/gi, " ")
    .replace(/[^\w\s\u3400-\u9fff:-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseHeuristicCommand(utterance: string): ParsedHeuristicCommand {
  const raw = utterance.trim();
  const cleaned = stripHeuristicFillers(raw);
  const compact = raw.replace(/\s+/g, "");

  const click = /^(?:click|press|tap|hit)\s+(.+)$/i.exec(cleaned);
  if (click?.[1]) {
    return { action: "click", target: click[1].replace(/\b(the|button)\b/gi, " ").replace(/\s+/g, " ").trim(), value: null };
  }
  if (compact.startsWith(ZH_CLICK_SHORT) || compact.startsWith(ZH_CLICK)) {
    const target = raw.replace(ZH_CLICK_SHORT, "").replace(ZH_CLICK, "").trim();
    return { action: "click", target, value: null };
  }

  const typeIn = /^(?:type|enter|input|fill)\s+(.+?)\s+(?:in|into)\s+(.+)$/i.exec(cleaned);
  if (typeIn?.[1] && typeIn[2]) {
    return { action: "type", target: typeIn[2].trim(), value: typeIn[1].trim() };
  }
  const fillWith = /^(?:fill|set)\s+(.+?)\s+with\s+(.+)$/i.exec(cleaned);
  if (fillWith?.[1] && fillWith[2]) {
    return { action: "type", target: fillWith[1].trim(), value: fillWith[2].trim() };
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

  const scroll = /^scroll to\s+(.+)$/i.exec(cleaned);
  if (scroll?.[1]) {
    return { action: "scroll", target: scroll[1].trim(), value: null };
  }
  if (raw.includes(ZH_SCROLL)) {
    return { action: "scroll", target: raw.replace(ZH_SCROLL, "").trim(), value: null };
  }

  return { action: "unknown", target: cleaned, value: null };
}

async function clickSubstring(page: BenchmarkPage, target: string): Promise<void> {
  const needle = target.replace(/\b(first|second|third)\b/g, " ").replace(/\s+/g, " ").trim();
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const role = page.getByRole("button", { name: pattern });
  const count = await role.count();
  if (count > 0) {
    await role.first().click({ timeout: 400 });
    return;
  }
  await page.getByText(pattern).first().click({ timeout: 400 });
}

async function fillSubstring(page: BenchmarkPage, target: string | null, value: string): Promise<void> {
  if (target) {
    const pattern = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const field = page.getByLabel(pattern);
    if ((await field.count()) > 0 && field.fill) {
      await field.first().fill?.(value, { timeout: 400 });
      return;
    }
  }
  const fallback = page.locator("input, textarea");
  await fallback.fill(value, { timeout: 400 });
}

async function selectHeuristic(page: BenchmarkPage, target: string | null, value: string): Promise<void> {
  if (target) {
    const pattern = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const dropdown = page.getByLabel(pattern);
    if ((await dropdown.count()) > 0 && dropdown.selectOption) {
      await dropdown.first().selectOption?.(value, { timeout: 400 });
      return;
    }
  }
  await page.locator("select").selectOption(value, { timeout: 400 });
}

export async function executeHeuristicUtterance(page: BenchmarkPage, utterance: string): Promise<void> {
  const parsed = parseHeuristicCommand(utterance);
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
    const role = page.getByRole("button", { name: pattern });
    const locator = (await role.count()) > 0 ? role.first() : page.getByText(pattern).first();
    await locator.scrollIntoViewIfNeeded?.({ timeout: 400 });
  }
}

export async function runHeuristicTask(page: BenchmarkPage, task: BenchmarkTask): Promise<void> {
  for (const partial of task.partials) {
    try {
      await executeHeuristicUtterance(page, partial);
    } catch {
      // Stronger baseline still executes every transcript, including partials.
    }
  }
  try {
    await executeHeuristicUtterance(page, task.utterance);
  } catch {
    // Leave the DOM unchanged when heuristic matching fails.
  }
  if (task.followUp === "confirm") {
    try {
      await executeHeuristicUtterance(page, "yes");
    } catch {
      // No confirmation gate.
    }
  }
  if (task.followUp === "cancel") {
    try {
      await executeHeuristicUtterance(page, "cancel");
    } catch {
      // No confirmation gate.
    }
  }
}
