import type { LiveWebPage } from "../page-state.js";

const ZH_CLICK = "\u70b9\u51fb";
const ZH_OPEN = "\u6253\u5f00";
const ZH_ENTER = "\u8fdb\u5165";
const ZH_SWITCH = "\u5207\u5230";
const ZH_SEARCH = "\u641c\u4e00\u4e0b";
const ZH_CHECK = "\u52fe\u9009";
const ACTION_TIMEOUT = 2500;
const CLICK_ROLES = ["button", "link", "tab", "menuitem", "combobox", "option", "checkbox"];

export function parseLiveHeuristicCommand(utterance: string): {
  action: "click" | "type" | "select" | "scroll" | "unknown";
  target: string | null;
  value: string | null;
} {
  const raw = utterance.trim();
  const compact = raw.replace(/\s+/g, "");
  const click = /^(?:click|press|tap|open)\s+(.+)$/i.exec(raw);
  if (click?.[1]) {
    return { action: "click", target: click[1].trim(), value: null };
  }
  for (const prefix of [ZH_CLICK, ZH_OPEN, ZH_ENTER, ZH_SWITCH, ZH_CHECK]) {
    if (compact.startsWith(prefix) && compact.length > prefix.length) {
      return { action: "click", target: raw.replace(prefix, "").trim(), value: null };
    }
  }
  const typeIn = /^(?:type|enter|input|fill)\s+(.+?)\s+(?:in|into)\s+(.+)$/i.exec(raw);
  if (typeIn?.[1] && typeIn[2]) {
    return { action: "type", target: typeIn[2].trim(), value: typeIn[1].trim() };
  }
  if (raw.startsWith(ZH_SEARCH)) {
    return { action: "type", target: null, value: raw.slice(ZH_SEARCH.length).trim() };
  }
  const zhType = /^\u5728(.+?)(?:\u91cc\u8f93\u5165)(.+)$/.exec(compact);
  if (zhType?.[1] && zhType[2]) {
    return { action: "type", target: zhType[1], value: zhType[2] };
  }
  const selectFrom = /^(?:select|choose)\s+(.+?)\s+from\s+(.+)$/i.exec(raw);
  if (selectFrom?.[1] && selectFrom[2]) {
    return { action: "select", target: selectFrom[2].trim(), value: selectFrom[1].trim() };
  }
  const selectBare = /^(?:select|choose)\s+(.+)$/i.exec(raw);
  if (selectBare?.[1]) {
    return { action: "select", target: null, value: selectBare[1].trim() };
  }
  const scroll = /^scroll to\s+(.+)$/i.exec(raw);
  if (scroll?.[1]) {
    return { action: "scroll", target: scroll[1].trim(), value: null };
  }
  return { action: "unknown", target: raw, value: null };
}

async function clickSubstring(page: LiveWebPage, target: string): Promise<void> {
  const pattern = new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  for (const role of CLICK_ROLES) {
    const locator = page.getByRole(role, { name: pattern });
    if ((await locator.count()) > 0) {
      await locator.first().click({ timeout: ACTION_TIMEOUT });
      return;
    }
  }
  await page.getByText(pattern).first().click({ timeout: ACTION_TIMEOUT });
}

export async function executeLiveHeuristicUtterance(page: LiveWebPage, utterance: string): Promise<void> {
  const parsed = parseLiveHeuristicCommand(utterance);
  if (parsed.action === "click" && parsed.target) {
    await clickSubstring(page, parsed.target);
    return;
  }
  if (parsed.action === "type" && parsed.value !== null) {
    if (parsed.target) {
      const field = page.getByLabel(new RegExp(parsed.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
      if ((await field.count()) > 0) {
        await field.first().fill?.(parsed.value, { timeout: ACTION_TIMEOUT });
        return;
      }
    }
    const search = page.getByRole("searchbox");
    if ((await search.count()) > 0) {
      await search.first().fill?.(parsed.value, { timeout: ACTION_TIMEOUT });
      return;
    }
    await page.locator("input, textarea").first().fill?.(parsed.value, { timeout: ACTION_TIMEOUT });
    return;
  }
  if (parsed.action === "select" && parsed.value) {
    const combo = page.getByRole("combobox");
    if ((await combo.count()) > 0) {
      await combo.first().click({ timeout: ACTION_TIMEOUT });
    }
    await page.getByRole("option", { name: parsed.value }).first().click({ timeout: ACTION_TIMEOUT });
    return;
  }
  if (parsed.action === "scroll" && parsed.target) {
    await page.getByText(parsed.target).first().scrollIntoViewIfNeeded?.({ timeout: ACTION_TIMEOUT });
  }
}

export async function runLiveHeuristicTask(page: LiveWebPage, utterance: string, partials: readonly string[]): Promise<void> {
  for (const partial of partials) {
    try {
      await executeLiveHeuristicUtterance(page, partial);
    } catch {
      // Heuristic partials execute every transcript, including incomplete ones.
    }
  }
  try {
    await executeLiveHeuristicUtterance(page, utterance);
  } catch {
    // Leave the live page unchanged when heuristic matching fails.
  }
}
