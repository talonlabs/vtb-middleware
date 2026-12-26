import type { LiveWebPage } from "../page-state.js";

const CLICK_ROLES = ["button", "link", "tab", "menuitem", "combobox", "option", "checkbox"];
const ACTION_TIMEOUT = 2500;

export function parseLiveNaiveCommand(utterance: string): {
  action: "click" | "type" | "select" | "scroll" | "unknown";
  target: string | null;
  value: string | null;
} {
  const text = utterance.trim();
  const click = /^(?:click|press|tap)\s+(.+)$/i.exec(text);
  if (click?.[1]) {
    return { action: "click", target: click[1].trim(), value: null };
  }
  const typeIn = /^(?:type|enter|input)\s+(.+?)\s+(?:in|into)\s+(.+)$/i.exec(text);
  if (typeIn?.[1] && typeIn[2]) {
    return { action: "type", target: typeIn[2].trim(), value: typeIn[1].trim() };
  }
  const selectFrom = /^select\s+(.+?)\s+from\s+(.+)$/i.exec(text);
  if (selectFrom?.[1] && selectFrom[2]) {
    return { action: "select", target: selectFrom[2].trim(), value: selectFrom[1].trim() };
  }
  const selectBare = /^(?:select|choose)\s+(.+)$/i.exec(text);
  if (selectBare?.[1]) {
    return { action: "select", target: null, value: selectBare[1].trim() };
  }
  const scroll = /^scroll to\s+(.+)$/i.exec(text);
  if (scroll?.[1]) {
    return { action: "scroll", target: scroll[1].trim(), value: null };
  }
  return { action: "unknown", target: text, value: null };
}

async function clickByName(page: LiveWebPage, name: string): Promise<void> {
  for (const role of CLICK_ROLES) {
    const locator = page.getByRole(role, { name });
    if ((await locator.count()) > 0) {
      await locator.first().click({ timeout: ACTION_TIMEOUT });
      return;
    }
  }
  await page.getByText(name).first().click({ timeout: ACTION_TIMEOUT });
}

export async function executeLiveNaiveUtterance(page: LiveWebPage, utterance: string): Promise<void> {
  const parsed = parseLiveNaiveCommand(utterance);
  if (parsed.action === "click" && parsed.target) {
    await clickByName(page, parsed.target);
    return;
  }
  if (parsed.action === "type" && parsed.target && parsed.value !== null) {
    const field = page.getByLabel(parsed.target);
    if ((await field.count()) > 0) {
      await field.first().fill?.(parsed.value, { timeout: ACTION_TIMEOUT });
      return;
    }
    await page.getByRole("textbox", { name: parsed.target }).first().fill?.(parsed.value, { timeout: ACTION_TIMEOUT });
    return;
  }
  if (parsed.action === "select" && parsed.value) {
    if (parsed.target) {
      const combo = page.getByRole("combobox", { name: parsed.target });
      if ((await combo.count()) > 0) {
        await combo.first().click({ timeout: ACTION_TIMEOUT });
      }
    }
    await page.getByRole("option", { name: parsed.value }).first().click({ timeout: ACTION_TIMEOUT });
    return;
  }
  if (parsed.action === "scroll" && parsed.target) {
    await page.getByText(parsed.target).first().scrollIntoViewIfNeeded?.({ timeout: ACTION_TIMEOUT });
  }
}

export async function runLiveNaiveTask(page: LiveWebPage, utterance: string, partials: readonly string[]): Promise<void> {
  for (const partial of partials) {
    try {
      await executeLiveNaiveUtterance(page, partial);
    } catch {
      // Naive partials execute opportunistically.
    }
  }
  try {
    await executeLiveNaiveUtterance(page, utterance);
  } catch {
    // Leave the live page unchanged when the naive locator path fails.
  }
}
