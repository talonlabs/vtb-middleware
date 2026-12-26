import type { SpaStressTask } from "../types.js";
import type { SpaStressPage } from "../page-state.js";

const CLICK_ROLES = ["button", "switch", "checkbox", "tab", "menuitem", "combobox", "option", "link"];
const ACTION_TIMEOUT = 120;

export interface ParsedSpaNaiveCommand {
  action: "click" | "type" | "select" | "scroll" | "unknown";
  target: string | null;
  value: string | null;
}

export function parseSpaNaiveCommand(utterance: string): ParsedSpaNaiveCommand {
  const text = utterance.trim();
  const click = /^(?:click|press|tap)\s+(.+)$/i.exec(text);
  if (click?.[1]) {
    return { action: "click", target: click[1].trim(), value: null };
  }
  const typeIn = /^(?:type|enter|input)\s+(.+?)\s+(?:in|into)\s+(.+)$/i.exec(text);
  if (typeIn?.[1] && typeIn[2]) {
    return { action: "type", target: typeIn[2].trim(), value: typeIn[1].trim() };
  }
  const fillWith = /^(?:fill|set)\s+(.+?)\s+with\s+(.+)$/i.exec(text);
  if (fillWith?.[1] && fillWith[2]) {
    return { action: "type", target: fillWith[1].trim(), value: fillWith[2].trim() };
  }
  const selectFrom = /^select\s+(.+?)\s+from\s+(.+)$/i.exec(text);
  if (selectFrom?.[1] && selectFrom[2]) {
    return { action: "select", target: selectFrom[2].trim(), value: selectFrom[1].trim() };
  }
  const selectBare = /^select\s+(.+)$/i.exec(text);
  if (selectBare?.[1]) {
    return { action: "select", target: null, value: selectBare[1].trim() };
  }
  const scroll = /^scroll to\s+(.+)$/i.exec(text);
  if (scroll?.[1]) {
    return { action: "scroll", target: scroll[1].trim(), value: null };
  }
  return { action: "unknown", target: text, value: null };
}

async function clickByName(page: SpaStressPage, name: string): Promise<void> {
  for (const role of CLICK_ROLES) {
    const locator = page.getByRole(role, { name });
    if ((await locator.count()) > 0) {
      await locator.first().click({ timeout: ACTION_TIMEOUT });
      return;
    }
  }
  await page.getByText(name).first().click({ timeout: ACTION_TIMEOUT });
}

async function fillByLabel(page: SpaStressPage, target: string, value: string): Promise<void> {
  const field = page.getByLabel(target);
  if ((await field.count()) > 0 && field.fill) {
    await field.first().fill?.(value, { timeout: ACTION_TIMEOUT });
    return;
  }
  const editable = page.getByRole("textbox", { name: target });
  if ((await editable.count()) > 0 && editable.fill) {
    await editable.first().fill?.(value, { timeout: ACTION_TIMEOUT });
    return;
  }
  throw new Error(`No fillable field named ${target}`);
}

async function selectAria(page: SpaStressPage, target: string | null, value: string): Promise<void> {
  if (target) {
    const native = page.getByLabel(target);
    if ((await native.count()) > 0 && native.selectOption) {
      try {
        await native.first().selectOption?.(value, { timeout: ACTION_TIMEOUT });
        return;
      } catch {
        // Fall through to ARIA combobox handling.
      }
    }
    const combo = page.getByRole("combobox", { name: target });
    if ((await combo.count()) > 0) {
      await combo.first().click({ timeout: ACTION_TIMEOUT });
    }
  } else {
    const combos = page.getByRole("combobox");
    if ((await combos.count()) > 0) {
      await combos.first().click({ timeout: ACTION_TIMEOUT });
    }
  }
  const option = page.getByRole("option", { name: value });
  if ((await option.count()) > 0) {
    await option.first().click({ timeout: ACTION_TIMEOUT });
    return;
  }
  await page.getByText(value).first().click({ timeout: ACTION_TIMEOUT });
}

export async function executeSpaNaiveUtterance(page: SpaStressPage, utterance: string): Promise<void> {
  const parsed = parseSpaNaiveCommand(utterance);
  if (parsed.action === "click" && parsed.target) {
    await clickByName(page, parsed.target);
    return;
  }
  if (parsed.action === "type" && parsed.target && parsed.value !== null) {
    await fillByLabel(page, parsed.target, parsed.value);
    return;
  }
  if (parsed.action === "select" && parsed.value) {
    await selectAria(page, parsed.target, parsed.value);
    return;
  }
  if (parsed.action === "scroll" && parsed.target) {
    const locator = page.getByText(parsed.target);
    if (!locator.scrollIntoViewIfNeeded) {
      throw new Error("Locator cannot scroll");
    }
    await locator.first().scrollIntoViewIfNeeded?.({ timeout: ACTION_TIMEOUT });
  }
}

export async function runSpaNaiveTask(page: SpaStressPage, task: SpaStressTask): Promise<void> {
  for (const partial of task.partials) {
    try {
      await executeSpaNaiveUtterance(page, partial);
    } catch {
      // Partial transcripts execute opportunistically.
    }
  }
  try {
    await executeSpaNaiveUtterance(page, task.utterance);
  } catch {
    // Leave the DOM unchanged when the naive locator path fails.
  }
  if (task.followUp === "confirm") {
    try {
      await executeSpaNaiveUtterance(page, "yes");
    } catch {
      // Confirmation is not a naive browser command.
    }
  }
  if (task.followUp === "cancel") {
    try {
      await executeSpaNaiveUtterance(page, "cancel");
    } catch {
      // Cancel is not a naive browser command.
    }
  }
}
