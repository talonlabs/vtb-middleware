const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const BLOCKED_PROTOCOLS = new Set(["file:", "javascript:", "data:", "chrome:", "chrome-extension:", "about:"]);

export class OriginPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OriginPolicyError";
  }
}

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.trim().toLowerCase());
}

export function parseExactOrigin(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new OriginPolicyError(`Invalid origin: ${value}`);
  }
  if (parsed.username || parsed.password) {
    throw new OriginPolicyError("Origins must not include credentials.");
  }
  if (parsed.protocol === "https:") {
    return parsed.origin;
  }
  if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) {
    return parsed.origin;
  }
  throw new OriginPolicyError(
    "Allowed origins must be exact HTTPS origins, or HTTP origins on loopback development hosts.",
  );
}

export function normalizeAllowedOrigins(origins: string[]): string[] {
  if (origins.length === 0) {
    throw new OriginPolicyError("At least one allowed origin is required.");
  }
  return [...new Set(origins.map((origin) => parseExactOrigin(origin)))];
}

export function urlOrigin(url: string): string | null {
  if (url === "about:blank") {
    return "about:blank";
  }
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) {
      return null;
    }
    if (BLOCKED_PROTOCOLS.has(parsed.protocol) || parsed.protocol === "about:") {
      return null;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    if (parsed.protocol === "http:" && !isLoopbackHost(parsed.hostname)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isUrlAllowed(url: string, allowedOrigins: readonly string[]): boolean {
  const origin = urlOrigin(url);
  if (origin === "about:blank") {
    return true;
  }
  return origin !== null && allowedOrigins.includes(origin);
}

export function assertUrlAllowed(url: string, allowedOrigins: readonly string[]): void {
  if (!isUrlAllowed(url, allowedOrigins)) {
    throw new OriginPolicyError(`URL is outside the origin allowlist: ${url}`);
  }
}
