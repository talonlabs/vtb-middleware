import type { LiveWebPageState, LiveWebSetup, LiveWebTask } from "./types.js";

export interface LiveWebLocator {
  click(options?: { timeout?: number }): Promise<void>;
  fill?(value: string, options?: { timeout?: number }): Promise<void>;
  press?(key: string, options?: { timeout?: number }): Promise<void>;
  scrollIntoViewIfNeeded?(options?: { timeout?: number }): Promise<void>;
  count(): Promise<number>;
  first(): LiveWebLocator;
  nth(index: number): LiveWebLocator;
}

export interface LiveWebPage {
  goto(url: string, options?: { waitUntil?: string; timeout?: number }): Promise<{ status(): number } | null>;
  url(): string;
  title(): Promise<string>;
  evaluate<T, A = unknown>(pageFunction: ((arg: A) => T | Promise<T>) | string, arg?: A): Promise<T>;
  locator(selector: string): LiveWebLocator;
  getByRole(role: string, options?: { name?: string | RegExp }): LiveWebLocator;
  getByText(text: string | RegExp, options?: { exact?: boolean }): LiveWebLocator;
  getByLabel(text: string | RegExp, options?: { exact?: boolean }): LiveWebLocator;
  waitForTimeout?(ms: number): Promise<void>;
  waitForLoadState?(state?: string, options?: { timeout?: number }): Promise<void>;
}

export async function isBotChallenge(page: LiveWebPage): Promise<boolean> {
  const title = (await page.title()).toLowerCase();
  if (
    title.includes("just a moment") ||
    title.includes("attention required") ||
    title.includes("access denied") ||
    title.includes("captcha")
  ) {
    return true;
  }
  const body = await page.evaluate(() => {
    const root = globalThis as unknown as {
      document: {
        body?: { innerText?: string; innerHTML?: string };
        documentElement?: { innerHTML?: string };
      };
    };
    const text = (root.document.body?.innerText ?? "").slice(0, 800).toLowerCase();
    const html = (
      root.document.body?.innerHTML ??
      root.document.documentElement?.innerHTML ??
      ""
    )
      .slice(0, 4000)
      .toLowerCase();
    return { text, html };
  });
  if (
    body.text.includes("checking your browser") ||
    body.text.includes("verify you are human") ||
    body.text.includes("unusual traffic") ||
    body.text.includes("please verify")
  ) {
    return true;
  }
  // DataDome / similar anti-bot interstitials often leave sparse body text but
  // inject identifiable script/iframe markers into the HTML.
  return (
    body.html.includes("datadome") ||
    body.html.includes("captcha-delivery.com") ||
    body.html.includes("geo.captcha-delivery") ||
    body.html.includes("cf-challenge") ||
    body.html.includes("challenge-platform")
  );
}

async function gotoLive(page: LiveWebPage, url: string): Promise<{ status(): number } | null> {
  let response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (!(await isBotChallenge(page))) {
      return response;
    }
    if (page.waitForTimeout) {
      await page.waitForTimeout(2500);
    }
    response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
  }
  if (await isBotChallenge(page)) {
    throw new Error("bot challenge interstitial blocked the live page");
  }
  return response;
}

export async function probeLiveSite(
  page: LiveWebPage,
  url: string,
): Promise<{ reachable: boolean; status: number | null; error: string | null }> {
  try {
    const response = await gotoLive(page, url);
    const status = response?.status() ?? null;
    if (status !== null && status >= 400) {
      return { reachable: false, status, error: `HTTP ${status}` };
    }
    const interactive = await page.evaluate(() => {
      const root = globalThis as unknown as {
        document: { querySelectorAll(selector: string): { length: number } };
      };
      return root.document.querySelectorAll("a, button, input, select, [role='button'], [role='link'], [role='tab']").length;
    });
    if (interactive <= 0) {
      return { reachable: false, status, error: "page loaded without interactive controls" };
    }
    return { reachable: true, status, error: null };
  } catch (error) {
    return { reachable: false, status: null, error: error instanceof Error ? error.message : String(error) };
  }
}

async function applySetup(page: LiveWebPage, setup: LiveWebSetup): Promise<void> {
  if (setup === "todo-seed") {
    const input = page.locator(".new-todo");
    await input.fill?.("Buy milk", { timeout: 3000 });
    await input.press?.("Enter", { timeout: 3000 });
    await input.fill?.("Walk dog", { timeout: 3000 });
    await input.press?.("Enter", { timeout: 3000 });
    return;
  }
  if (setup === "dialog-open") {
    await page.getByRole("button", { name: "Add Delivery Address" }).click({ timeout: 4000 });
    if (page.waitForTimeout) {
      await page.waitForTimeout(250);
    }
    return;
  }
  if (setup === "the-internet-tables") {
    await gotoLive(page, "https://the-internet.herokuapp.com/tables");
    return;
  }
  if (setup === "the-internet-login") {
    await gotoLive(page, "https://the-internet.herokuapp.com/login");
    return;
  }
  if (setup === "the-internet-dropdown") {
    await gotoLive(page, "https://the-internet.herokuapp.com/dropdown");
    return;
  }
  if (setup === "expand-form") {
    await gotoLive(page, "https://practice.expandtesting.com/form-validation");
    return;
  }
  if (setup === "datatables-ready") {
    await gotoLive(page, "https://datatables.net/examples/basic_init/zero_configuration.html");
    if (page.waitForTimeout) {
      await page.waitForTimeout(800);
    }
  }
}

export async function prepareLiveTask(page: LiveWebPage, startUrl: string, task: LiveWebTask): Promise<void> {
  await gotoLive(page, startUrl);
  if (page.waitForTimeout) {
    await page.waitForTimeout(900);
  }
  await dismissCommonBanners(page);
  await waitForLiveWidgets(page);
  await applySetup(page, task.setup);
  if (task.setup !== "none" && page.waitForTimeout) {
    await page.waitForTimeout(400);
  }
  await dismissCommonBanners(page);
}

async function waitForLiveWidgets(page: LiveWebPage): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const ready = await page.evaluate(() => {
      const root = globalThis as unknown as {
        document: {
          getElementById(id: string): { textContent?: string | null } | null;
          querySelector(selector: string): unknown;
        };
      };
      const href = (globalThis as unknown as { location: { href: string } }).location.href;
      const combo = root.document.getElementById("combo1");
      const dialog = root.document.getElementById("dialog1");
      if (href.includes("combobox-select-only") && (!combo || !(combo.textContent || "").trim())) {
        return false;
      }
      if (href.includes("dialog-modal") && !dialog) {
        return false;
      }
      if (href.includes("datatables.net") && !root.document.querySelector("table.dataTable, table#example, table")) {
        return false;
      }
      return true;
    });
    if (ready) {
      return;
    }
    if (page.waitForTimeout) {
      await page.waitForTimeout(200);
    }
  }
}

async function dismissCommonBanners(page: LiveWebPage): Promise<void> {
  const labels = [
    "Accept all",
    "Accept All",
    "I agree",
    "Got it",
    "Accept",
    "OK",
    "Close",
    "\u540c\u610f",
    "\u6211\u77e5\u9053\u4e86",
    "\u5173\u95ed",
  ];
  for (const label of labels) {
    try {
      const button = page.getByRole("button", { name: label });
      if ((await button.count()) > 0) {
        await button.first().click({ timeout: 800 });
      }
    } catch {
      // Live sites vary; banner dismissal is best-effort and never fakes a pass.
    }
  }
}

export async function readLiveState(page: LiveWebPage): Promise<LiveWebPageState> {
  return page.evaluate(() => {
    const root = globalThis as unknown as {
      document: {
        title: string;
        body?: { innerText?: string };
        querySelector(selector: string): {
          value?: string;
          checked?: boolean;
          hidden?: boolean;
          textContent?: string | null;
          classList?: { contains(name: string): boolean };
          getAttribute(name: string): string | null;
          querySelector(selector: string): { textContent?: string | null } | null;
        } | null;
        querySelectorAll(selector: string): ArrayLike<{
          id?: string;
          className?: string;
          name?: string;
          placeholder?: string;
          value?: string;
          type?: string;
          checked?: boolean;
          textContent?: string | null;
          classList?: { contains(name: string): boolean };
          getAttribute(name: string): string | null;
          querySelector(selector: string): { textContent?: string | null } | null;
        }>;
        getElementById(id: string): {
          hidden?: boolean;
          textContent?: string | null;
          getAttribute(name: string): string | null;
          value?: string;
        } | null;
      };
      location: { href: string };
      getComputedStyle(element: unknown): { display: string };
    };
    const inputs: Record<string, string> = {};
    const checked: Record<string, boolean> = {};
    for (const element of Array.from(root.document.querySelectorAll("input, textarea"))) {
      const key = element.id || element.className || element.getAttribute("aria-label") || element.name || element.placeholder;
      if (!key) {
        continue;
      }
      inputs[key] = element.value ?? "";
      if (element.type === "checkbox") {
        checked[key] = Boolean(element.checked);
      }
    }
    const newTodo = root.document.querySelector(".new-todo");
    if (newTodo) {
      inputs[".new-todo"] = newTodo.value ?? "";
    }
    const search =
      root.document.querySelector("#searchInput") ||
      root.document.querySelector("input[type=search]") ||
      root.document.querySelector("input[name=search]");
    if (search) {
      inputs["#searchInput"] = search.value ?? "";
      inputs["input[type=search]"] = search.value ?? "";
    }
    if (!inputs["#searchInput"]) {
      for (const element of Array.from(root.document.querySelectorAll("input, textarea"))) {
        const label = `${element.getAttribute("aria-label") || ""} ${element.placeholder || ""}`.toLowerCase();
        if (label.includes("search") && element.value) {
          inputs["#searchInput"] = element.value;
          inputs["input[type=search]"] = element.value;
          break;
        }
      }
    }
    const username = root.document.getElementById("username");
    if (username) {
      inputs["#username"] = username.value ?? "";
    }
    const password = root.document.getElementById("password");
    if (password) {
      inputs["#password"] = password.value ?? "";
    }
    const contact = root.document.getElementById("validationCustom01");
    if (contact) {
      inputs["#validationCustom01"] = contact.value ?? "";
    }
    const dialogInput = root.document.querySelector("#dialog1 input");
    if (dialogInput) {
      inputs["#dialog1 input"] = dialogInput.value ?? "";
    }
    const dialog = root.document.getElementById("dialog1");
    const dialogOpen = Boolean(
      dialog && !dialog.hidden && dialog.getAttribute("aria-hidden") !== "true" && root.getComputedStyle(dialog).display !== "none",
    );
    const combo = root.document.getElementById("combo1");
    const todos = Array.from(root.document.querySelectorAll(".todo-list li"));
    const todoTexts = todos.map((item) => (item.querySelector("label")?.textContent || item.textContent || "").trim());
    const todoCompleted: Record<string, boolean> = {};
    for (const item of todos) {
      const text = (item.querySelector("label")?.textContent || "").trim();
      todoCompleted[text] = Boolean(item.classList?.contains("completed"));
    }
    const toggle = root.document.querySelector(".todo-list .toggle");
    if (toggle) {
      checked[".todo-list .toggle"] = Boolean(toggle.checked);
    }
    return {
      url: root.location.href,
      title: root.document.title,
      bodyText: root.document.body?.innerText ?? "",
      dialogOpen,
      comboText: (combo?.textContent || "").replace(/\s+/g, " ").trim(),
      inputs,
      checked,
      todoTexts,
      todoCompleted,
    };
  });
}

export function liveStateMutated(before: LiveWebPageState, after: LiveWebPageState): boolean {
  return (
    before.url !== after.url ||
    before.dialogOpen !== after.dialogOpen ||
    before.comboText !== after.comboText ||
    JSON.stringify(before.inputs) !== JSON.stringify(after.inputs) ||
    JSON.stringify(before.todoTexts) !== JSON.stringify(after.todoTexts) ||
    JSON.stringify(before.todoCompleted) !== JSON.stringify(after.todoCompleted)
  );
}
