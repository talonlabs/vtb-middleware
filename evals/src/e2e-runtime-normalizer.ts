import {
  SCHEMA_VERSION,
  type ActionVerb,
  type IntentIR,
  type Locale,
  type RiskLevel,
  type TargetDescriptor,
  type VoiceInput,
} from "@talonlabs/protocol";
import type { IntentNormalizer, PluginContext } from "@talonlabs/core";

const FILLER_PATTERN =
  /\b(um+|uh+|er+|ah+|please|okay|ok|hey|just|kindly|the|a|an|button|field|box|control)\b/gi;

const ZH_SUBMIT = "\u63d0\u4ea4";
const ZH_EMAIL = "\u90ae\u7bb1";
const ZH_CLICK = "\u70b9\u51fb";

interface ParsedCommand {
  action: ActionVerb;
  target: string | null;
  value: string | null;
  riskLevel: RiskLevel;
  requiresConfirmation: boolean;
  reasons: string[];
}

export function cleanUtterance(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u3002\uff0c\uff01\uff1f,.!?;:]+/g, " ")
    .replace(FILLER_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function targetDescriptor(name: string, locale: Locale, roleHint?: string): TargetDescriptor {
  return {
    raw: name,
    normalized: name,
    locale,
    roleHint,
    nameHint: name,
    crossLingual: locale !== "en",
  };
}

function parseCommand(cleaned: string, raw: string): ParsedCommand {
  const zhRaw = raw.replace(/\s+/g, "");

  if (
    cleaned === "cancel" ||
    cleaned === "never mind" ||
    zhRaw.includes("\u53d6\u6d88")
  ) {
    return {
      action: "cancel",
      target: null,
      value: null,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const typeMatch =
    /^(?:type|enter|input|fill)\s+(.+?)\s+(?:into|in|on)\s+(.+)$/.exec(cleaned) ??
    /^(?:type|enter|input|fill)\s+(.+)$/.exec(cleaned);
  if (typeMatch) {
    const value = typeMatch[1]?.trim() ?? "";
    const target = (typeMatch[2] ?? inferTypeTarget(value, cleaned)).trim();
    return {
      action: "type",
      target,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  if (zhRaw.includes(ZH_EMAIL) && (zhRaw.includes("\u8f93\u5165") || zhRaw.includes("\u586b"))) {
    const email = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(raw)?.[0] ?? "user@example.com";
    return {
      action: "type",
      target: "Email",
      value: email,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const clickMatch = /^(?:click|press|tap|hit)\s+(.+)$/.exec(cleaned);
  const zhClick = zhRaw.startsWith(ZH_CLICK) ? zhRaw.slice(ZH_CLICK.length) : null;
  const clickTarget = clickMatch?.[1]?.trim() ?? zhClick;
  if (clickTarget) {
    const highRisk = isHighRiskTarget(clickTarget, zhRaw);
    return {
      action: "click",
      target: canonicalizeTarget(clickTarget),
      value: null,
      riskLevel: highRisk ? "high" : "low",
      requiresConfirmation: highRisk,
      reasons: highRisk ? ["destructive click"] : [],
    };
  }

  if (cleaned.includes("delete") || zhRaw.includes("\u5220\u9664")) {
    return {
      action: "click",
      target: "Delete",
      value: null,
      riskLevel: "high",
      requiresConfirmation: true,
      reasons: ["destructive delete"],
    };
  }

  if (cleaned === "submit" || zhRaw === ZH_SUBMIT) {
    return {
      action: "click",
      target: "Submit",
      value: null,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  return {
    action: "unknown",
    target: cleaned.length > 0 ? cleaned : raw,
    value: null,
    riskLevel: "low",
    requiresConfirmation: false,
    reasons: [],
  };
}

function inferTypeTarget(value: string, cleaned: string): string {
  if (cleaned.includes("email") || value.includes("@")) {
    return "Email";
  }
  if (cleaned.includes("search") || cleaned.includes("query")) {
    return "Search";
  }
  if (cleaned.includes("message") || cleaned.includes("note")) {
    return "Message";
  }
  return "Email";
}

function canonicalizeTarget(target: string): string {
  const compact = target.replace(/\s+/g, "");
  if (compact === "submit" || compact === ZH_SUBMIT) {
    return "Submit";
  }
  if (compact === "delete" || compact === "\u5220\u9664") {
    return "Delete";
  }
  if (compact === "save" || compact === "\u4fdd\u5b58") {
    return "Save";
  }
  if (compact === "email" || compact === ZH_EMAIL) {
    return "Email";
  }
  if (compact === "search" || compact === "\u641c\u7d22") {
    return "Search";
  }
  if (compact === "message") {
    return "Message";
  }
  return target;
}

function isHighRiskTarget(target: string, zhRaw: string): boolean {
  const compact = target.replace(/\s+/g, "").toLowerCase();
  return compact.includes("delete") || compact.includes("\u5220\u9664") || zhRaw.includes("\u5220\u9664");
}

function roleHintFor(action: ActionVerb, target: string | null): string | undefined {
  if (action === "type") {
    return "textbox";
  }
  if (action === "click") {
    return "button";
  }
  return undefined;
}

export function createE2eRuntimeNormalizer(): IntentNormalizer {
  return {
    async normalize(input: VoiceInput, _context: PluginContext): Promise<IntentIR> {
      const cleaned = cleanUtterance(input.transcript.normalized || input.transcript.raw);
      const parsed = parseCommand(cleaned, input.transcript.raw);
      const locale = input.locale;
      const target =
        parsed.action === "cancel" || parsed.action === "unknown"
          ? parsed.action === "unknown" && parsed.target
            ? targetDescriptor(parsed.target, locale)
            : null
          : parsed.target
            ? targetDescriptor(parsed.target, locale, roleHintFor(parsed.action, parsed.target))
            : null;

      const parameters: IntentIR["parameters"] = {};
      if (parsed.value) {
        parameters.text = parsed.value;
      }

      return {
        schemaVersion: SCHEMA_VERSION,
        intentId: `intent_${input.utteranceId}`,
        sessionId: input.sessionId,
        utteranceId: input.utteranceId,
        action: parsed.action,
        target,
        parameters,
        language: input.language,
        safety: {
          riskLevel: parsed.riskLevel,
          requiresConfirmation: parsed.requiresConfirmation,
          reasons: parsed.reasons,
        },
      };
    },
  };
}
