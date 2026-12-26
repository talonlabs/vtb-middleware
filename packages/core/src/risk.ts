import type { IntentIR } from "@talonlabs/protocol";

export interface HighRiskClassification {
  highRisk: boolean;
  reasons: string[];
}

const ENGLISH_TERMS = [
  "delete",
  "remove",
  "reset",
  "revoke",
  "wire",
  "transfer",
  "purge",
  "destroy",
  "terminate",
  "erase",
  "discard",
  "withdraw",
  "retire",
  "remit",
  "sweep",
  "checkout",
  "purchase",
  "pay",
  "refund",
] as const;

const ENGLISH_PHRASES = [
  "close account",
  "close card",
  "cancel hold",
  "cancel order",
  "cancel subscription",
  "cancel trip",
  "cancel booking",
  "cancel reservation",
  "pay now",
  "retire token",
  "hide thread",
  "refund payment",
] as const;

const CHINESE_TERMS = [
  "\u5220\u9664",
  "\u79fb\u9664",
  "\u91cd\u7f6e",
  "\u64a4\u9500",
  "\u7535\u6c47",
  "\u8f6c\u8d26",
  "\u6e05\u7a7a",
  "\u9500\u6bc1",
  "\u7ec8\u6b62",
  "\u5173\u95ed\u8d26\u6237",
  "\u5173\u95ed\u5361\u7247",
  "\u5173\u5361",
  "\u7ed3\u8d26",
  "\u4ed8\u6b3e",
  "\u8d2d\u4e70",
  "\u4e22\u5f03",
  "\u64a4\u56de",
  "\u6c47\u6b3e",
  "\u9000\u6b3e",
  "\u53d6\u6d88\u884c\u7a0b",
  "\u53d6\u6d88\u9884\u8ba2",
] as const;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasEnglishTerm(haystack: string, term: string): boolean {
  return new RegExp(`\\b${escapeRegExp(term)}\\b`, "i").test(haystack);
}

/**
 * Classify destructive, irreversible, and financial actions from a label or
 * utterance. Matching is case-insensitive and uses English word boundaries so
 * ordinary labels such as Payroll stay low-risk.
 */
export function classifyHighRiskAction(text: string): HighRiskClassification {
  const raw = text.trim();
  if (raw.length === 0) {
    return { highRisk: false, reasons: [] };
  }
  if (/^(?:open|show|view)(?:\b|(?=[A-Z]))/i.test(raw) || raw.startsWith("\u6253\u5f00") || raw.startsWith("\u5c55\u5f00")) {
    return { highRisk: false, reasons: [] };
  }

  const reasons: string[] = [];
  const lowered = raw.toLowerCase();
  const compact = raw.replace(/\s+/g, "");

  for (const phrase of ENGLISH_PHRASES) {
    if (lowered.includes(phrase)) {
      reasons.push(`high-risk phrase ${phrase}`);
    }
  }
  for (const term of ENGLISH_TERMS) {
    if (hasEnglishTerm(raw, term)) {
      reasons.push(`high-risk term ${term}`);
    }
  }
  for (const term of CHINESE_TERMS) {
    if (raw.includes(term) || compact.includes(term)) {
      reasons.push(`high-risk term ${term}`);
    }
  }

  return { highRisk: reasons.length > 0, reasons };
}

function normalizeLabel(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function queryLabels(intent: IntentIR): string[] {
  return [intent.target?.raw, intent.target?.normalized, intent.target?.nameHint].filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
}

/**
 * Tab navigation is non-destructive only when the spoken target names that tab.
 * Lexicon synonyms such as Delete -> Erase must not bypass confirmation just
 * because a differently labeled tab happened to share the delete concept.
 */
function tabNamedByQuery(intent: IntentIR, matchedAccessibleName?: string | null): boolean {
  const tabName = normalizeLabel(matchedAccessibleName ?? "");
  if (tabName.length === 0) {
    return false;
  }
  return queryLabels(intent).some((label) => {
    const query = normalizeLabel(label);
    return query === tabName || query.startsWith(`${tabName} `) || tabName.startsWith(`${query} `);
  });
}

export function intentRequiresConfirmation(
  intent: IntentIR,
  matchedRole?: string | null,
  matchedAccessibleName?: string | null,
): boolean {
  const isTab = Boolean(matchedRole && matchedRole.trim().toLowerCase() === "tab");
  const tabIsNamed = isTab && tabNamedByQuery(intent, matchedAccessibleName);

  if (isTab && tabIsNamed) {
    const utterance = queryLabels(intent).join(" ");
    if (!/\b(delete|remove|destroy|erase|revoke|terminate)\b/i.test(utterance)) {
      return false;
    }
  }
  if (
    intent.safety.requiresConfirmation ||
    intent.safety.riskLevel === "high" ||
    intent.safety.riskLevel === "critical"
  ) {
    if (isTab && tabIsNamed) {
      return false;
    }
    return true;
  }
  if (intent.action !== "click") {
    return false;
  }
  const haystack = queryLabels(intent).join(" ");
  return classifyHighRiskAction(haystack).highRisk;
}
