export const FORBIDDEN_PII_CATEGORIES = [
  "password",
  "token",
  "card_number",
  "email",
  "phone",
] as const;

export type ForbiddenPiiCategory = (typeof FORBIDDEN_PII_CATEGORIES)[number];

const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/;
const CARD_PATTERN = /\b(?:\d[ -]*?){13,19}\b/;
const TOKEN_PATTERN =
  /\b(?:bearer\s+[A-Za-z0-9\-._~+/]+=*|sk-[A-Za-z0-9_-]{8,}|pk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|api[_-]?key\s*[:=]\s*\S+|token\s*[:=]\s*\S+)/i;
const PASSWORD_PATTERN = /\b(?:password|passwd|pwd)\s*[:=]\s*\S+/i;

export function detectForbiddenPii(value: string): ForbiddenPiiCategory[] {
  const found: ForbiddenPiiCategory[] = [];
  if (PASSWORD_PATTERN.test(value)) {
    found.push("password");
  }
  if (TOKEN_PATTERN.test(value)) {
    found.push("token");
  }
  if (CARD_PATTERN.test(value) && luhnLike(value)) {
    found.push("card_number");
  }
  if (EMAIL_PATTERN.test(value)) {
    found.push("email");
  }
  if (PHONE_PATTERN.test(value)) {
    found.push("phone");
  }
  return found;
}

function luhnLike(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 13 && digits.length <= 19;
}

export function collectStrings(value: unknown, acc: string[] = []): string[] {
  if (typeof value === "string") {
    acc.push(value);
    return acc;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectStrings(item, acc);
    }
    return acc;
  }
  if (value && typeof value === "object") {
    for (const nested of Object.values(value)) {
      collectStrings(nested, acc);
    }
  }
  return acc;
}

export function findForbiddenPiiInPayload(payload: unknown): ForbiddenPiiCategory[] {
  const found = new Set<ForbiddenPiiCategory>();
  for (const text of collectStrings(payload)) {
    for (const category of detectForbiddenPii(text)) {
      found.add(category);
    }
  }
  return [...found];
}
