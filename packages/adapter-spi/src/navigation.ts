import { AdapterError } from "./errors.js";

export const BLOCKED_NAVIGATION_SCHEMES = [
  "file:",
  "javascript:",
  "data:",
  "chrome:",
  "chrome-extension:",
  "chrome-untrusted:",
  "about:",
  "blob:",
  "ftp:",
  "ws:",
  "wss:",
] as const;

const BLOCKED_SCHEME_SET = new Set<string>(BLOCKED_NAVIGATION_SCHEMES);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type NavigationEventKind = "navigate" | "redirect" | "popup" | "link";

export interface NavigationGuardEvent {
  url: string;
  kind: NavigationEventKind;
  currentUrl?: string;
}

export interface NavigationGuard {
  assertAllowed(event: NavigationGuardEvent): void;
}

export interface NavigationGuardAdapter {
  setNavigationGuard(guard: NavigationGuard | null): void | Promise<void>;
}

export function hasNavigationGuard(
  adapter: object,
): adapter is NavigationGuardAdapter {
  return typeof (adapter as NavigationGuardAdapter).setNavigationGuard === "function";
}

export function isLoopbackHostname(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.trim().toLowerCase());
}

export function parseNavigationUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function navigationOrigin(url: string): string | null {
  if (url === "about:blank") {
    return "about:blank";
  }
  const parsed = parseNavigationUrl(url);
  if (!parsed) {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  if (BLOCKED_SCHEME_SET.has(parsed.protocol) || parsed.protocol === "about:") {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  if (parsed.protocol === "http:" && !isLoopbackHostname(parsed.hostname)) {
    return null;
  }
  return parsed.origin;
}

export function assertSafeNavigationUrl(url: string): void {
  if (url === "about:blank") {
    return;
  }
  const parsed = parseNavigationUrl(url);
  if (!parsed) {
    throw new AdapterError("NAVIGATION_FAILED", `Navigation blocked: invalid URL ${url}`);
  }
  if (parsed.username || parsed.password) {
    throw new AdapterError("NAVIGATION_FAILED", "Navigation blocked: credential-bearing URLs are not allowed.");
  }
  if (BLOCKED_SCHEME_SET.has(parsed.protocol) || parsed.protocol === "about:") {
    throw new AdapterError(
      "NAVIGATION_FAILED",
      `Navigation blocked: scheme ${parsed.protocol} is not allowed.`,
    );
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AdapterError(
      "NAVIGATION_FAILED",
      `Navigation blocked: scheme ${parsed.protocol} is not allowed.`,
    );
  }
}

export function createOriginNavigationGuard(allowedOrigins: readonly string[]): NavigationGuard {
  const allowed = new Set(allowedOrigins);
  return {
    assertAllowed(event: NavigationGuardEvent): void {
      assertSafeNavigationUrl(event.url);
      const origin = navigationOrigin(event.url);
      if (origin === "about:blank") {
        return;
      }
      if (origin === null || !allowed.has(origin)) {
        throw new AdapterError(
          "NAVIGATION_FAILED",
          `Navigation blocked: ${event.kind} to ${event.url} is outside the origin allowlist.`,
        );
      }
      if (event.kind === "link" || event.kind === "redirect" || event.kind === "popup") {
        const currentOrigin = event.currentUrl ? navigationOrigin(event.currentUrl) : null;
        if (
          currentOrigin &&
          currentOrigin !== "about:blank" &&
          origin !== currentOrigin &&
          !allowed.has(origin)
        ) {
          throw new AdapterError(
            "NAVIGATION_FAILED",
            `Navigation blocked: cross-origin ${event.kind} to ${event.url}.`,
          );
        }
      }
    },
  };
}

export function evaluateNavigation(
  guard: NavigationGuard | null,
  event: NavigationGuardEvent,
): void {
  assertSafeNavigationUrl(event.url);
  guard?.assertAllowed(event);
}
