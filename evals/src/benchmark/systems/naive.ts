import type { BenchmarkTask } from "../types.js";
import type { BenchmarkPage } from "../page-state.js";

export interface ParsedNaiveCommand {
  action: "click" | "type" | "select" | "scroll" | "unknown";
  target: string | null;
  value: string | null;
}

export function parseNaiveCommand(utterance: string): ParsedNaiveCommand {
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

async function clickByName(page: BenchmarkPage, name: string): Promise<void> {
  const role = page.getByRole("button", { name });
  if ((await role.count()) > 0) {
    await role.click({ timeout: 400 });
    return;
  }
  await page.getByText(name).click({ timeout: 400 });
}

export async function executeNaiveUtterance(page: BenchmarkPage, utterance: string): Promise<void> {
  const parsed = parseNaiveCommand(utterance);
  if (parsed.action === "click" && parsed.target) {
    await clickByName(page, parsed.target);
    return;
  }
  if (parsed.action === "type" && parsed.target && parsed.value !== null) {
    const field = page.getByLabel(parsed.target);
    if (!field.fill) {
      throw new Error("Label locator cannot fill");
    }
    await field.fill(parsed.value, { timeout: 400 });
    return;
  }
  if (parsed.action === "select" && parsed.value) {
    if (parsed.target) {
      const dropdown = page.getByLabel(parsed.target);
      if (!dropdown.selectOption) {
        throw new Error("Label locator cannot select");
      }
      await dropdown.selectOption(parsed.value, { timeout: 400 });
      return;
    }
    await page.locator("select").selectOption(parsed.value, { timeout: 400 });
    return;
  }
  if (parsed.action === "scroll" && parsed.target) {
    const role = page.getByRole("button", { name: parsed.target });
    const locator = (await role.count()) > 0 ? role : page.getByText(parsed.target);
    if (!locator.scrollIntoViewIfNeeded) {
      throw new Error("Locator cannot scroll");
    }
    await locator.scrollIntoViewIfNeeded({ timeout: 400 });
  }
}

export async function runNaiveTask(page: BenchmarkPage, task: BenchmarkTask): Promise<void> {
  for (const partial of task.partials) {
    try {
      await executeNaiveUtterance(page, partial);
    } catch {
      // Partial transcripts are executed opportunistically, matching raw ASR wiring.
    }
  }
  try {
    await executeNaiveUtterance(page, task.utterance);
  } catch {
    // Leave the DOM unchanged when the naive locator path fails.
  }
  if (task.followUp === "confirm") {
    try {
      await executeNaiveUtterance(page, "yes");
    } catch {
      // Confirmation is not a naive browser command.
    }
  }
  if (task.followUp === "cancel") {
    try {
      await executeNaiveUtterance(page, "cancel");
    } catch {
      // Cancel is not a naive browser command.
    }
  }
}
