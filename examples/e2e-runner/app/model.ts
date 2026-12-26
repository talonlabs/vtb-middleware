import {
  EN_CHECKOUT,
  EN_DELETE,
  EN_EMAIL,
  EN_LOGIN,
  EN_PASSWORD,
  EN_QUERY,
  EN_SAVE,
  EN_SEARCH,
  ZH_CHECKOUT,
  ZH_DELETE,
  ZH_EMAIL,
  ZH_LOGIN,
  ZH_PASSWORD,
  ZH_QUERY,
  ZH_SAVE,
  ZH_SEARCH,
} from "./labels.ts";

export interface AppElement {
  elementId: string;
  fingerprint: string;
  role: string;
  accessibleName: string;
  text: string;
  tagName: string;
  attributes: Record<string, string>;
  boundingBox: { x: number; y: number; width: number; height: number };
  visible: boolean;
  enabled: boolean;
  focused: boolean;
  value: string;
  selector: string;
}

export interface AppPageState {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  status: string;
  lastAction: string;
  elements: AppElement[];
}

function box(x: number, y: number, width = 160, height = 32) {
  return { x, y, width, height };
}

function field(
  id: string,
  name: string,
  y: number,
  extras: Partial<AppElement> = {},
): AppElement {
  return {
    elementId: `el_${id}`,
    fingerprint: `fp_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`,
    role: extras.role ?? "textbox",
    accessibleName: name,
    text: extras.text ?? "",
    tagName: extras.tagName ?? "input",
    attributes: { id, name: id, "aria-label": name, ...(extras.attributes ?? {}) },
    boundingBox: extras.boundingBox ?? box(24, y, 240, 32),
    visible: true,
    enabled: true,
    focused: false,
    value: extras.value ?? "",
    selector: `#${id}`,
  };
}

function button(id: string, name: string, x: number, y: number): AppElement {
  return {
    elementId: `el_${id}`,
    fingerprint: `fp_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`,
    role: "button",
    accessibleName: name,
    text: name,
    tagName: "button",
    attributes: { id, type: "button" },
    boundingBox: box(x, y, 140, 36),
    visible: true,
    enabled: true,
    focused: false,
    value: "",
    selector: `#${id}`,
  };
}

export function createInitialPage(url: string): AppPageState {
  return {
    url,
    title: "VTB Bilingual Demo",
    viewport: { width: 1280, height: 720 },
    status: "idle",
    lastAction: "",
    elements: [
      field("email", EN_EMAIL, 48),
      field("email-zh", ZH_EMAIL, 88),
      field("password", EN_PASSWORD, 128, { attributes: { type: "password" } }),
      field("password-zh", ZH_PASSWORD, 168, { attributes: { type: "password" } }),
      button("login", EN_LOGIN, 24, 216),
      button("login-zh", ZH_LOGIN, 180, 216),
      field("query", EN_QUERY, 280),
      field("query-zh", ZH_QUERY, 320),
      button("search", EN_SEARCH, 24, 368),
      button("search-zh", ZH_SEARCH, 180, 368),
      button("checkout", EN_CHECKOUT, 24, 424),
      button("checkout-zh", ZH_CHECKOUT, 180, 424),
      button("delete", EN_DELETE, 24, 480),
      button("delete-zh", ZH_DELETE, 180, 480),
      button("save-left", EN_SAVE, 24, 536),
      button("save-right", EN_SAVE, 180, 536),
      button("save-zh-left", ZH_SAVE, 336, 536),
      button("save-zh-right", ZH_SAVE, 492, 536),
    ],
  };
}

export function clonePage(page: AppPageState): AppPageState {
  return structuredClone(page);
}

export function findBySelector(page: AppPageState, selector: string): AppElement | undefined {
  const id = selector.startsWith("#") ? selector.slice(1) : selector;
  return page.elements.find(
    (element) => element.selector === selector || element.attributes.id === id,
  );
}

export function applyClick(page: AppPageState, element: AppElement): void {
  for (const item of page.elements) {
    item.focused = item.elementId === element.elementId;
  }
  page.lastAction = `click:${element.attributes.id ?? element.elementId}`;
  const id = element.attributes.id ?? "";
  if (id === "search" || id === "search-zh") {
    const query = page.elements.find((item) => item.attributes.id === (id === "search" ? "query" : "query-zh"));
    page.status = `searched:${query?.value ?? ""}`;
    page.title = "Search results";
    return;
  }
  if (id === "login" || id === "login-zh") {
    page.status = "logged-in";
    page.title = "Signed in";
    return;
  }
  if (id === "checkout" || id === "checkout-zh") {
    page.status = "checked-out";
    page.title = "Checkout complete";
    return;
  }
  if (id === "delete" || id === "delete-zh") {
    page.status = "deleted";
    page.title = "Account deleted";
    return;
  }
  if (id.startsWith("save")) {
    page.status = `saved:${id}`;
    page.title = "Saved";
  }
}

export function applyType(page: AppPageState, element: AppElement, text: string, clear: boolean): void {
  const next = clear ? text : `${element.value}${text}`;
  element.value = next;
  element.text = next;
  for (const item of page.elements) {
    item.focused = item.elementId === element.elementId;
  }
  page.lastAction = `type:${element.attributes.id ?? element.elementId}`;
}

export function resetPage(page: AppPageState, url: string): void {
  const fresh = createInitialPage(url);
  page.url = fresh.url;
  page.title = fresh.title;
  page.status = fresh.status;
  page.lastAction = fresh.lastAction;
  page.elements = fresh.elements;
}