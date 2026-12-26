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

const ZH_CLICK = "\u70b9\u51fb";
const ZH_CLICK_SHORT = "\u70b9\u4e00\u4e0b";
const ZH_DELETE = "\u5220\u9664";
const ZH_CHECKOUT = "\u7ed3\u8d26";

interface ParsedCommand {
  action: ActionVerb;
  target: string | null;
  value: string | null;
  riskLevel: RiskLevel;
  requiresConfirmation: boolean;
  reasons: string[];
}

function cleanUtterance(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u3002\uff0c\uff01\uff1f,.!?;:]+/g, " ")
    .replace(FILLER_PATTERN, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isHighRisk(target: string, raw: string): boolean {
  const haystack = `${target} ${raw}`.toLowerCase();
  const compact = `${target}${raw}`.replace(/\s+/g, "");
  return (
    haystack.includes("delete") ||
    haystack.includes("checkout") ||
    compact.includes(ZH_DELETE) ||
    compact.includes(ZH_CHECKOUT)
  );
}

function parseCommand(cleaned: string, raw: string): ParsedCommand {
  const zhRaw = raw.replace(/\s+/g, "");
  if (cleaned === "cancel" || zhRaw.includes("\u53d6\u6d88")) {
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
    return {
      action: "type",
      target: (typeMatch[2] ?? "Email").trim(),
      value: typeMatch[1]?.trim() ?? "",
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const zhType =
    /^\u5728\s*(.+?)\s*(?:\u6846\u91cc|\u91cc|\u6846)?(?:\u8f93\u5165|\u586b\u5199|\u586b\u5165|\u586b)\s*(.+)$/.exec(
      raw.trim(),
    );
  if (zhType) {
    return {
      action: "type",
      target: zhType[1]?.trim() ?? "Query",
      value: zhType[2]?.trim() ?? "",
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const clickMatch = /^(?:click|press|tap|hit)\s+(.+)$/.exec(cleaned);
  let clickTarget = clickMatch?.[1]?.trim() ?? null;
  if (!clickTarget && zhRaw.startsWith(ZH_CLICK_SHORT)) {
    clickTarget = raw.replace(ZH_CLICK_SHORT, "").trim();
  }
  if (!clickTarget && zhRaw.startsWith(ZH_CLICK)) {
    clickTarget = raw.slice(raw.indexOf(ZH_CLICK) + ZH_CLICK.length).replace(/\u6309\u94ae/g, "").trim();
  }
  if (clickTarget) {
    const highRisk = isHighRisk(clickTarget, raw);
    return {
      action: "click",
      target: clickTarget,
      value: null,
      riskLevel: highRisk ? "high" : "low",
      requiresConfirmation: highRisk,
      reasons: highRisk ? ["high-risk click"] : [],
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

function targetDescriptor(name: string, locale: Locale, action: ActionVerb): TargetDescriptor {
  return {
    raw: name,
    normalized: name,
    locale,
    roleHint: action === "type" ? "textbox" : action === "click" ? "button" : undefined,
    nameHint: name,
    crossLingual: locale !== "en",
  };
}

export function createLocalIntentNormalizer(): IntentNormalizer {
  return {
    async normalize(input: VoiceInput, _context: PluginContext): Promise<IntentIR> {
      const cleaned = cleanUtterance(input.transcript.normalized || input.transcript.raw);
      const parsed = parseCommand(cleaned, input.transcript.raw);
      const locale = input.locale;
      const target =
        parsed.action === "cancel"
          ? null
          : parsed.target
            ? targetDescriptor(parsed.target, locale, parsed.action)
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
