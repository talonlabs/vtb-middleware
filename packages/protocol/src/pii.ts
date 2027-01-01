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

const PASSWORD_LABEL = String.raw`(?:["']?(?:\b(?:password|passwd|pwd|passphrase)\b|\u5bc6\u7801|\u53e3\u4ee4|\u5bc6\u94a5)["']?)`;
const PASSWORD_SEPARATOR = String.raw`(?:\s*[:=\uFF1A\uFF1D]\s*|\s+(?:is)\s+|\s*(?:\u662f|\u4e3a)\s*)`;
const PASSWORD_QUOTED_VALUE = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\u201C(?:\\.|[^\u201D\\])*\u201D|\u300C(?:\\.|[^\u300D\\])*\u300D)`;
const PASSWORD_VALUE = String.raw`(?:${PASSWORD_QUOTED_VALUE}|\S+)`;
const PASSWORD_SOURCE = `${PASSWORD_LABEL}(?:${PASSWORD_SEPARATOR}${PASSWORD_VALUE}|\\s+(?=${PASSWORD_QUOTED_VALUE}|\\S*(?:\\d|[^\\w\\s]))${PASSWORD_VALUE})`;

export function passwordSecretPattern(flags = "i"): RegExp {
  return new RegExp(PASSWORD_SOURCE, flags);
}

export function redactPasswordSecrets(value: string, replacement = "[redacted]"): string {
  return value.replace(passwordSecretPattern("gi"), replacement);
}

export function detectForbiddenPii(value: string): ForbiddenPiiCategory[] {
  const found: ForbiddenPiiCategory[] = [];
  if (passwordSecretPattern("i").test(value)) {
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
