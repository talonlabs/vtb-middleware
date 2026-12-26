import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";

const NAVIGATION_ROLES = new Set(["link", "tab"]);
const PRIMARY_LANDMARKS = new Set(["main", "nav", "header"]);

export function isCollapsedControl(element: InteractiveElement): boolean {
  return element.attributes["data-vtb-collapsed"] === "true";
}

export function isMatchableControl(element: InteractiveElement): boolean {
  return element.enabled && (element.visible || isCollapsedControl(element));
}

export function isNavigationControl(element: InteractiveElement): boolean {
  return NAVIGATION_ROLES.has(element.role) || element.tagName.toLowerCase() === "a";
}

export function resolvedHref(element: InteractiveElement): string {
  return (element.href ?? element.attributes.href ?? "").trim();
}

export function normalizeHref(value: string, baseUrl = "https://vtb.invalid/"): string {
  const raw = value.trim();
  if (raw.length === 0) {
    return "";
  }
  try {
    const url = new URL(raw, baseUrl);
    url.hash = url.hash;
    url.hostname = url.hostname.toLowerCase();
    if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
      url.port = "";
    }
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.slice(0, -1);
    }
    return url.href;
  } catch {
    return raw.replace(/\/+$/, "").toLowerCase();
  }
}

export function hrefsEquivalent(left: InteractiveElement, right: InteractiveElement, baseUrl?: string): boolean {
  const leftHref = normalizeHref(resolvedHref(left), baseUrl);
  const rightHref = normalizeHref(resolvedHref(right), baseUrl);
  return leftHref.length > 0 && leftHref === rightHref;
}

const LOCALE_SEGMENT = /^[a-z]{2}(?:-[a-z0-9]{2,8})?$/i;

export function localeFromUrl(value: string, baseUrl = "https://vtb.invalid/"): string | null {
  const normalized = normalizeHref(value, baseUrl);
  if (normalized.length === 0) {
    return null;
  }
  try {
    const url = new URL(normalized);
    const segment = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return LOCALE_SEGMENT.test(segment) ? segment.toLowerCase() : null;
  } catch {
    return null;
  }
}

function stripLocalePath(value: string, baseUrl?: string): string {
  const normalized = normalizeHref(value, baseUrl);
  if (normalized.length === 0) {
    return "";
  }
  try {
    const url = new URL(normalized);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] && LOCALE_SEGMENT.test(parts[0])) {
      parts.shift();
    }
    url.pathname = `/${parts.join("/")}`;
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.slice(0, -1);
    }
    return url.href;
  } catch {
    return normalized;
  }
}

export function hrefsLocaleEquivalent(
  left: InteractiveElement,
  right: InteractiveElement,
  baseUrl?: string,
): boolean {
  if (hrefsEquivalent(left, right, baseUrl)) {
    return true;
  }
  const leftHref = stripLocalePath(resolvedHref(left), baseUrl);
  const rightHref = stripLocalePath(resolvedHref(right), baseUrl);
  return leftHref.length > 0 && leftHref === rightHref;
}

export function localePreferenceScore(element: InteractiveElement, snapshot: DOMSnapshot): number {
  const pageLocale =
    localeFromUrl(snapshot.url) ??
    (snapshot.pageLanguage === "en" || snapshot.pageLanguage === "zh" ? snapshot.pageLanguage : null);
  if (!pageLocale) {
    return 0;
  }
  const hrefLocale = localeFromUrl(resolvedHref(element), snapshot.url);
  if (!hrefLocale) {
    return 0;
  }
  if (hrefLocale === pageLocale || hrefLocale.startsWith(`${pageLocale}-`) || pageLocale.startsWith(`${hrefLocale}-`)) {
    return 2;
  }
  if (hrefLocale.slice(0, 2) === pageLocale.slice(0, 2)) {
    return 1;
  }
  return 0;
}

export function landmarkPriority(element: InteractiveElement): number {
  switch (element.landmark) {
    case "main":
      return 5;
    case "nav":
      return 4;
    case "header":
      return 3;
    case "aside":
      return 2;
    case "footer":
      return 0;
    default:
      return 1;
  }
}

export function isInViewport(element: InteractiveElement, snapshot: DOMSnapshot): boolean {
  const box = element.boundingBox;
  if (box.width <= 0 || box.height <= 0) {
    return false;
  }
  return (
    box.y < snapshot.viewport.height &&
    box.y + box.height > 0 &&
    box.x < snapshot.viewport.width &&
    box.x + box.width > 0
  );
}

export function isPrimaryLandmark(element: InteractiveElement): boolean {
  return element.landmark !== undefined && PRIMARY_LANDMARKS.has(element.landmark);
}

export function rowLabelOf(element: InteractiveElement): string {
  return (element.attributes["data-row-label"] ?? "").trim();
}
