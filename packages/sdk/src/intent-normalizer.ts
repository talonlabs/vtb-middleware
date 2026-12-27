import {
  SCHEMA_VERSION,
  type ActionVerb,
  type DOMSnapshot,
  type IntentIR,
  type Locale,
  type RiskLevel,
  type TargetDescriptor,
  type VoiceInput,
} from "@talonlabs/protocol";
import { classifyHighRiskAction, type IntentNormalizer, type PluginContext } from "@talonlabs/core";
import { extractEmailLikeValue, looksLikeSpokenEmail, normalizeSpokenDictation } from "./dictation.js";
import { classifySpokenResolution, extractClickOrdinal, isRepairFollowUp, parseRepairHint } from "./phrases.js";
import { resolveBareSelectTarget, resolveBareTypeTarget, splitConcatenatedFieldValue } from "./select-target.js";
import type { SessionMemory } from "./session-memory.js";
import { resolveDomCommandFallback } from "./dom-command-fallback.js";
import { isCancelUtterance, preprocessSpokenUtterance } from "./spoken-language.js";

const FILLER_PATTERN =
  /\b(um+|uh+|er+|ah+|please|okay|ok|hey|just|kindly|the|a|an|button|field|box)\b/gi;

const ZH_CLICK = "\u70b9\u51fb";
const ZH_CLICK_TRAD = "\u9ede\u64ca";
const ZH_CLICK_SHORT = "\u70b9\u4e00\u4e0b";
const ZH_TAP = "\u70b9";
const ZH_SUBMIT = "\u63d0\u4ea4";
const ZH_EMAIL = "\u90ae\u7bb1";
const ZH_SEARCH = "\u641c\u7d22";
const ZH_QUERY = "\u67e5\u8be2";
const ZH_DELETE = "\u5220\u9664";
const ZH_CHECKOUT = "\u7ed3\u8d26";
const ZH_SAVE = "\u4fdd\u5b58";
const ZH_MESSAGE = "\u7559\u8a00";
const ZH_TYPE_IN = "\u8f93\u5165";
const ZH_TYPE_IN_TRAD = "\u8f38\u5165";
const ZH_FILL = "\u586b";
const ZH_COUNTRY = "\u56fd\u5bb6";
const ZH_SCROLL = "\u6eda\u52a8";
const ZH_SCREENSHOT = "\u622a\u56fe";
const ZH_SCREENSHOT_ALT = "\u622a\u5c4f";
const ZH_OPEN = "\u6253\u5f00";
const ZH_BACK = "\u8fd4\u56de";
const ZH_BACK_ALT = "\u540e\u9000";
const ZH_FORWARD = "\u524d\u8fdb";
const ZH_SELECT = "\u9009\u62e9";
const ZH_TURN_ON = "\u5f00\u542f";
const ZH_TURN_ON_TRAD = "\u958b\u555f";
const TYPE_FIELD_PREPOSITION = "(?:into|in|on|and)";
const SELECT_FIELD_PREPOSITION = "(?:from|in|on|for)";

const PAGE_SCROLL_AMOUNT = 240;
const PAGE_EDGE_AMOUNT = 100_000;

export interface ParsedCommand {
  action: ActionVerb;
  target: string | null;
  value: string | null;
  riskLevel: RiskLevel;
  requiresConfirmation: boolean;
  reasons: string[];
  ordinal?: number;
  spatialHint?: TargetDescriptor["spatialHint"];
  parameters?: IntentIR["parameters"];
  unresolvedSelect?: boolean;
  clarification?: string;
}

export function cleanUtterance(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u3002\uff0c\uff01\uff1f\uff1a,.!?;:]+/g, " ")
    .replace(FILLER_PATTERN, " ")
    .replace(/^(?:like|well)\b\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function targetDescriptor(
  name: string,
  locale: Locale,
  roleHint?: string,
  extras: Pick<ParsedCommand, "ordinal" | "spatialHint"> = {},
): TargetDescriptor {
  const descriptor: TargetDescriptor = {
    raw: name,
    normalized: name,
    locale,
    roleHint,
    nameHint: name,
    crossLingual: locale !== "en",
  };
  if (extras.ordinal !== undefined) {
    descriptor.ordinal = extras.ordinal;
  }
  if (extras.spatialHint !== undefined) {
    descriptor.spatialHint = extras.spatialHint;
  }
  return descriptor;
}

function canonicalizeTarget(target: string): string {
  const compact = target.replace(/\s+/g, "");
  const lowered = compact.toLowerCase();
  if (lowered === "submit" || compact === ZH_SUBMIT) {
    return "Submit";
  }
  if (lowered.includes("delete") || compact.includes(ZH_DELETE)) {
    return "Delete";
  }
  if (lowered === "checkout" || compact === ZH_CHECKOUT) {
    return "Checkout";
  }
  if (lowered === "save" || compact === ZH_SAVE) {
    return "Save";
  }
  if (lowered === "email" || compact === ZH_EMAIL) {
    return "Email";
  }
  if (lowered === "search" || compact === ZH_SEARCH) {
    return "Search";
  }
  if (lowered === "query" || compact === ZH_QUERY) {
    return "Query";
  }
  if (lowered === "message" || compact === ZH_MESSAGE) {
    return "Message";
  }
  if (lowered === "promocode" || lowered === "promo code" || lowered === "promo") {
    return "Promo Code";
  }
  if (lowered === "country" || compact === ZH_COUNTRY) {
    return "Country";
  }
  if (lowered === "page" || lowered === "window" || lowered === "screen") {
    return "page";
  }
  return stripRoleSuffix(target);
}

function stripRoleSuffix(target: string): string {
  return target.replace(/\s+(button|field|box)$/i, "").replace(/\s+/g, " ").trim() || target;
}

function isHighRiskTarget(target: string, raw: string): boolean {
  return classifyHighRiskAction(`${target} ${raw}`).highRisk;
}

function stripLeadingFillersOnly(raw: string): string {
  let current = raw.trim();
  let previous = "";
  while (previous !== current && current.length > 0) {
    previous = current;
    current = current
      .replace(
        /^(?:um+|uh+|er+|ah+|please|okay|ok|hey|just|kindly|like|well|and|but|so|then|now|a|an|the|we'll|we will|i'll|i will|i'd|i would)\s+/i,
        "",
      )
      .replace(/^(?:but\s+we'll|but\s+we\s+will|but\s+i\s+will|but\s+i'll)\s+/i, "")
      .replace(/\s+(?:please|thanks|thank you)$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  return current;
}

function sliceFromCommandVerb(raw: string, verbs: RegExp): string {
  const stripped = stripLeadingFillersOnly(raw);
  const match = verbs.exec(stripped);
  if (match && match.index > 0) {
    return stripped.slice(match.index).trim();
  }
  return stripped;
}

function stripUtteranceEdges(raw: string): string {
  return stripLeadingFillersOnly(raw)
    .replace(/[\u3002\uff0c\uff01\uff1f\uff1a,.!?;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTargetSentencePunctuation(target: string): string {
  return target.replace(/[\u3002\uff0c\uff01\uff1f\uff1a,.!?;:]+$/g, "").trim() || target;
}

function typeCommandSource(raw: string): string {
  const stripped = stripLeadingFillersOnly(raw);
  // Allow Whisper hyphenation onto the next token: "Type-Tune-S launching…".
  const verb = /\b(?:type|enter|input|fill|put|write)(?=[-_\s]|$)/i.exec(stripped);
  if (verb && verb.index > 0) {
    return stripped.slice(verb.index).trim();
  }
  return stripped;
}

function containsTypeVerb(text: string): boolean {
  return (
    /\b(?:type|enter|input|fill|put|write)(?=[-_\s]|$)/i.test(text) ||
    text.includes(ZH_TYPE_IN) ||
    text.includes(ZH_TYPE_IN_TRAD) ||
    text.includes("\u586b\u5199") ||
    text.includes("\u586b\u5165")
  );
}


function looksLikeFieldTarget(target: string): boolean {
  const lowered = target.toLowerCase().replace(/\s+/g, " ").trim();
  const tokens = lowered.split(/\s+/).filter(Boolean);
  return (
    /\b(query|search|email|message|workspace|promo|code|field|box|input|notes?|todo|task|title|name|label)\b/.test(
      lowered,
    ) ||
    tokens.length >= 3 ||
    target.includes(ZH_QUERY) ||
    target.includes(ZH_SEARCH) ||
    target.includes(ZH_EMAIL) ||
    target.includes(ZH_MESSAGE)
  );
}

function inferTypeTarget(value: string, cleaned: string, raw: string): string {
  const haystack = `${cleaned} ${raw}`.toLowerCase();
  if (
    haystack.includes("email") ||
    raw.includes(ZH_EMAIL) ||
    value.includes("@") ||
    looksLikeSpokenEmail(value)
  ) {
    return "Email";
  }
  if (haystack.includes("query") || raw.includes(ZH_QUERY)) {
    return "Query";
  }
  if (haystack.includes("search") || raw.includes(ZH_SEARCH)) {
    return "Search";
  }
  if (haystack.includes("message") || haystack.includes("note") || raw.includes(ZH_MESSAGE)) {
    return "Message";
  }
  return "Email";
}

function typedValue(value: string, fieldHint = ""): string {
  return normalizeSpokenDictation(value, fieldHint);
}

function parseTypeCommand(cleaned: string, raw: string): ParsedCommand | null {
  const source = typeCommandSource(raw);
  const fillWith =
    /^(?:type|enter|input|fill)\s+(.+?)\s+with\s+(.+)$/i.exec(source) ??
    /^(?:fill|set)\s+(.+?)\s+to\s+(.+)$/i.exec(source);
  if (fillWith?.[1] && fillWith[2]) {
    const target = canonicalizeTarget(stripTargetSentencePunctuation(fillWith[1].trim()).toLowerCase());
    const value = typedValue(fillWith[2].trim(), target);
    return {
      action: "type",
      target,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const searchMatch =
    /^(?:search(?:\s+for)?|look(?:\s+up)?|find)\s+(.+?)(?:\s+(?:in|into|on)\s+(.+))?$/i.exec(source);
  if (searchMatch?.[1]) {
    const value = typedValue(searchMatch[1].trim(), searchMatch[2] ?? "Search");
    const target = searchMatch[2]
      ? canonicalizeTarget(stripTargetSentencePunctuation(searchMatch[2].trim()).toLowerCase())
      : "Search";
    return {
      action: "type",
      target,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      unresolvedSelect: !searchMatch[2],
    };
  }

  const typeInto =
    new RegExp(
      `^(?:type|enter|input|fill|put|write)\\s+(.+?)\\s+(${TYPE_FIELD_PREPOSITION})\\s+(.+)$`,
      "i",
    ).exec(source) ?? null;
  if (typeInto?.[1] && typeInto[3]) {
    const rawValue = typeInto[1].trim();
    const preposition = (typeInto[2] ?? "").toLowerCase();
    const rawTarget = stripTargetSentencePunctuation(typeInto[3].trim());
    if (preposition !== "and" || looksLikeFieldTarget(rawTarget)) {
      const target = canonicalizeTarget(rawTarget.toLowerCase());
      const value = typedValue(rawValue, target);
      return {
        action: "type",
        target,
        value,
        riskLevel: "low",
        requiresConfirmation: false,
        reasons: [],
      };
    }
  }

  const typeMatch = /^(?:type|enter|input|fill)\s+(.+)$/i.exec(source);
  if (typeMatch) {
    const rawValue = typeMatch[1]?.trim() ?? "";
    const target = canonicalizeTarget(
      stripTargetSentencePunctuation(inferTypeTarget(rawValue, cleaned, raw)).trim().toLowerCase(),
    );
    const value = typedValue(rawValue, target);
    return {
      action: "type",
      target,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const zhTypeVerb = `(?:\\u586b\\u5199|\\u586b\\u5165|\\u586b|\\u8f93\\u5165|\\u8f38\\u5165)`;
  const zhFillWith =
    new RegExp(
      `^(?:\\u628a|\\u5c06)?\\s*(.+?)\\s*${zhTypeVerb}\\s*(?:\\u4e3a|\\u6210)\\s*(.+)$`,
    ).exec(raw.trim());
  if (zhFillWith?.[1] && zhFillWith[2]) {
    return {
      action: "type",
      target: canonicalizeTarget(stripTargetSentencePunctuation(zhFillWith[1].trim())),
      value: typedValue(zhFillWith[2].trim(), canonicalizeTarget(stripTargetSentencePunctuation(zhFillWith[1].trim()))),
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const zhRawNormalized = raw
    .trim()
    .replace(/[\u3002\uff0c\uff01\uff1f,.]+/g, " ")
    .replace(/\s+/g, " ");
  const zhType =
    new RegExp(
      `^\\u5728\\s*(.+?)\\s*(?:\\u6846\\u91cc|\\u91cc|\\u6846|\\u88e1|\\u88cf)?\\s*${zhTypeVerb}\\s*(.+)$`,
    ).exec(zhRawNormalized) ??
    new RegExp(
      `^\\u5728(.+?)(?:\\u91cc\\u8f93\\u5165|\\u91cc\\u8f38\\u5165|\\u91cc\\u586b|\\u4e2d\\u8f93\\u5165|\\u4e2d\\u8f38\\u5165)(.+)$`,
    ).exec(raw.replace(/\s+/g, "").replace(/[\u3002\uff0c,]+/g, ""));
  if (zhType) {
    return {
      action: "type",
      target: canonicalizeTarget(stripTargetSentencePunctuation(zhType[1]?.trim() ?? "Email")),
      value: typedValue(
        zhType[2]?.trim() ?? "",
        canonicalizeTarget(stripTargetSentencePunctuation(zhType[1]?.trim() ?? "Email")),
      ),
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const zhHelpFill = /^(?:\u5e2e\u6211\u586b\u4e00\u4e0b|\u5e2e\u6211\u586b|\u586b\u4e00\u4e0b)\s*(.+)$/.exec(
    raw.trim(),
  );
  if (zhHelpFill?.[1]) {
    return {
      action: "type",
      target: zhHelpFill[1],
      value: zhHelpFill[1],
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      unresolvedSelect: true,
    };
  }

  const zhSearch = /^(?:\u641c\u4e00\u4e0b|\u641c\u7d22|\u67e5\u627e)\s*(.+)$/.exec(raw.trim());
  if (zhSearch?.[1]) {
    return {
      action: "type",
      target: "Search",
      value: typedValue(zhSearch[1].trim(), "Search"),
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      unresolvedSelect: true,
    };
  }
  const zhLookup = /^(?:\u67e5\u4e00\u4e0b)\s*(.+)$/.exec(raw.trim());
  if (zhLookup?.[1]) {
    return {
      action: "type",
      target: "Query",
      value: typedValue(zhLookup[1].trim(), "Query"),
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      unresolvedSelect: true,
    };
  }

  if (
    (raw.includes(ZH_EMAIL) || cleaned.includes("email")) &&
    (raw.includes(ZH_TYPE_IN) || raw.includes(ZH_TYPE_IN_TRAD) || raw.includes(ZH_FILL))
  ) {
    const email = extractEmailLikeValue(raw) ?? typedValue(extractTrailingValue(raw), "Email");
    return {
      action: "type",
      target: "Email",
      value: email,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  return null;
}

function extractTrailingValue(raw: string): string {
  const parts = raw.trim().split(/\s+/);
  return parts[parts.length - 1] ?? "";
}

function extractBareLabelClick(cleaned: string, raw: string): string | null {
  const source = stripUtteranceEdges(raw);
  if (source.length === 0 || source.length > 48) {
    return null;
  }
  if (
    /^(?:type|enter|input|fill|select|choose|scroll|open|goto|navigate|screenshot)\b/i.test(cleaned) ||
    containsTypeVerb(cleaned) ||
    containsTypeVerb(source) ||
    containsTypeVerb(raw)
  ) {
    return null;
  }
  const hasCjk = /[\u3400-\u9fff]/.test(source);
  const hasLatin = /[A-Za-z]/.test(source);
  if (!hasCjk) {
    return null;
  }
  const tokens = source.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 4) {
    return null;
  }
  if (hasCjk && (hasLatin || tokens.length === 1)) {
    return source;
  }
  return null;
}

function extractClickTarget(cleaned: string, raw: string): string | null {
  const compact = raw.replace(/\s+/g, "");
  const zhClickPrefixes = [
    ZH_CLICK_SHORT,
    "\u5e6b\u6211\u9ede\u64ca",
    "\u5e2e\u6211\u9ede\u64ca",
    "\u628a\u6211\u9ede\u64ca",
    "\u5e6b\u6211\u70b9\u51fb",
    "\u5e2e\u6211\u70b9\u51fb",
    "\u628a\u6211\u70b9\u51fb",
    ZH_CLICK_TRAD,
    ZH_CLICK,
    "\u6253\u5f00",
    "\u8fdb\u5165",
    "\u70b9\u8fdb\u53bb",
    "\u5e2e\u6211\u70b9\u5f00",
    "\u5e6b\u6211\u70b9\u5f00",
    "\u70b9\u5f00",
    "\u5e2e\u6211\u70b9",
    "\u5e6b\u6211\u70b9",
    "\u6309\u4e00\u4e0b",
    "\u8fdb\u4e00\u4e0b",
    "\u5c55\u5f00",
    "\u5207\u5230",
    "\u8df3\u5230",
    "\u5173\u6389",
    "\u5e2e\u6211\u8fdb\u4e00\u4e0b",
    "\u5e6b\u6211\u8fdb\u4e00\u4e0b",
    "\u55ef\u90a3\u4e2a\u5e2e\u6211\u8fdb\u4e00\u4e0b",
  ];
  for (const prefix of zhClickPrefixes) {
    if (compact.startsWith(prefix) && compact.length > prefix.length) {
      const rawIndex = raw.indexOf(prefix);
      const extracted =
        rawIndex >= 0 ? raw.slice(rawIndex + prefix.length) : compact.slice(prefix.length);
      return extracted.replace(/\u6309\u94ae/g, "").trim();
    }
  }
  if (compact.startsWith(ZH_TAP) && compact.length > ZH_TAP.length) {
    return raw.slice(raw.indexOf(ZH_TAP) + ZH_TAP.length).replace(/\u4e00\u4e0b/g, "").replace(/\u6309\u94ae/g, "").trim();
  }

  // English path runs after Chinese prefixes so labels like "Open Page" are not
  // sliced at an interior "open" verb when the utterance already used
  // \u70b9\u51fb/\u70b9\u8fdb\u53bb.
  const clickSource = sliceFromCommandVerb(
    cleaned,
    /\b(?:click|press|tap|hit|open|expand|close|head|go|switch|jump|flip)\b/i,
  );
  const clickMatch =
    /^(?:click|press|tap|hit|open|expand|close)\s+(.+)$/.exec(clickSource) ??
    /^(?:head into|go into|switch(?:\s+over)?\s+to|jump to|flip to)\s+(.+)$/.exec(clickSource) ??
    /^(?:go ahead and )?(?:open|click)\s+(.+)$/.exec(clickSource);
  if (clickMatch?.[1]) {
    return clickMatch[1].trim();
  }
  return null;
}

const PAGE_EDGE_TARGETS = new Set(["top", "bottom", "page", "window", "screen"]);
const ZH_SCROLL_TO = "\u6eda\u52a8\u5230";
const ZH_SCROLL_TO_SHORT = "\u6eda\u5230";
const ZH_TOP = "\u9876\u90e8";
const ZH_BOTTOM = "\u5e95\u90e8";

function isPageEdgeTarget(target: string, zhRaw: string): boolean {
  const compact = target.replace(/\s+/g, "").toLowerCase();
  return (
    PAGE_EDGE_TARGETS.has(compact) ||
    compact === ZH_TOP ||
    compact === ZH_BOTTOM ||
    compact === "\u9876" ||
    compact === "\u5e95" ||
    zhRaw === `${ZH_SCROLL_TO}${ZH_TOP}` ||
    zhRaw === `${ZH_SCROLL_TO}${ZH_BOTTOM}`
  );
}

function extractElementScrollTarget(cleaned: string, raw: string): string | null {
  const english =
    /^(?:scroll|jump)\s+to\s+(?:the\s+)?(.+)$/.exec(cleaned) ??
    /^scroll\s+(?:down|up)\s+to\s+(?:the\s+)?(.+)$/.exec(cleaned) ??
    /^scroll\s+(?:the\s+)?(.+?)\s+into\s+view$/.exec(cleaned);
  if (english?.[1]) {
    const target = english[1].replace(/\s+(button|field|box)$/i, "").replace(/\s+/g, " ").trim();
    if (target.length > 0 && !isPageEdgeTarget(target, raw.replace(/\s+/g, ""))) {
      return target;
    }
  }

  const zhRaw = raw.replace(/\s+/g, "");
  const zhFind = zhRaw.match(/^(?:\u5f80\u4e0b\u6ed1\u627e\u5230|\u5f80\u4e0b\u627e\u5230|\u6ed1\u5230|\u7ffb\u5230|\u62c9\u5230)(.+)$/);
  if (zhFind?.[1] && !isPageEdgeTarget(zhFind[1], zhRaw)) {
    return zhFind[1];
  }
  const zhPrefix = zhRaw.startsWith(ZH_SCROLL_TO)
    ? ZH_SCROLL_TO
    : zhRaw.startsWith(ZH_SCROLL_TO_SHORT)
      ? ZH_SCROLL_TO_SHORT
      : null;
  if (!zhPrefix) {
    return null;
  }
  const extracted = zhRaw.slice(zhPrefix.length).replace(/\u6309\u94ae/g, "").trim();
  if (extracted.length === 0 || isPageEdgeTarget(extracted, zhRaw)) {
    return null;
  }
  return extracted;
}

function parseScrollCommand(cleaned: string, raw: string): ParsedCommand | null {
  const zhRaw = raw.replace(/\s+/g, "");
  const elementTarget = extractElementScrollTarget(cleaned, raw);
  if (elementTarget) {
    return {
      action: "scroll",
      target: canonicalizeTarget(elementTarget),
      value: null,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      parameters: { direction: "down" },
    };
  }

  const scrollLike =
    /\bscroll\b/.test(cleaned) ||
    zhRaw.includes(ZH_SCROLL) ||
    zhRaw.includes(ZH_SCROLL_TO_SHORT) ||
    zhRaw.includes("\u5f80\u4e0b") ||
    zhRaw.includes("\u5f80\u4e0a") ||
    cleaned.includes("page down") ||
    cleaned.includes("page up");
  if (!scrollLike && !/\b(?:go to|jump to)\s+(?:the\s+)?(?:top|bottom)\b/.test(cleaned)) {
    if (
      !(
        zhRaw.includes(ZH_TOP) ||
        zhRaw.includes(ZH_BOTTOM) ||
        zhRaw.includes("\u56de\u5230\u9876") ||
        zhRaw.includes("\u56de\u5230\u5e95")
      )
    ) {
      return null;
    }
  }

  let direction: "up" | "down" = "down";
  let amount = PAGE_SCROLL_AMOUNT;
  if (
    /\btop\b/.test(cleaned) ||
    zhRaw.includes(ZH_TOP) ||
    zhRaw.includes("\u56de\u5230\u9876") ||
    zhRaw.includes("\u5230\u9876")
  ) {
    direction = "up";
    amount = PAGE_EDGE_AMOUNT;
  } else if (
    /\bbottom\b/.test(cleaned) ||
    zhRaw.includes(ZH_BOTTOM) ||
    zhRaw.includes("\u56de\u5230\u5e95") ||
    zhRaw.includes("\u5230\u5e95")
  ) {
    direction = "down";
    amount = PAGE_EDGE_AMOUNT;
  } else if (
    /\bup\b/.test(cleaned) ||
    cleaned.includes("page up") ||
    zhRaw.includes("\u5411\u4e0a") ||
    zhRaw.includes("\u5f80\u4e0a") ||
    zhRaw.includes("\u4e0a\u6eda")
  ) {
    direction = "up";
  }

  return {
    action: "scroll",
    target: "page",
    value: null,
    riskLevel: "low",
    requiresConfirmation: false,
    reasons: [],
    parameters: { direction, amount },
  };
}

function parseScreenshotCommand(cleaned: string, raw: string): ParsedCommand | null {
  const zhRaw = raw.replace(/\s+/g, "");
  if (
    !/\b(screenshot|screen shot|capture screen)\b/.test(cleaned) &&
    !zhRaw.includes(ZH_SCREENSHOT) &&
    !zhRaw.includes(ZH_SCREENSHOT_ALT)
  ) {
    return null;
  }
  const fullPage =
    /\bfull(?:\s+page)?\b/.test(cleaned) ||
    zhRaw.includes("\u6574\u9875") ||
    zhRaw.includes("\u5168\u9875");
  return {
    action: "screenshot",
    target: null,
    value: null,
    riskLevel: "low",
    requiresConfirmation: false,
    reasons: [],
    parameters: { fullPage },
  };
}

function extractUrl(raw: string, cleaned: string): string | null {
  const explicit = /(https?:\/\/[^\s]+)/i.exec(raw)?.[1] ?? /(https?:\/\/[^\s]+)/i.exec(cleaned)?.[1];
  if (explicit) {
    return explicit.replace(/[.,;:!?]+$/, "");
  }
  const host =
    /\b(?:open|goto|go to|navigate(?: to)?|visit)\s+([a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?)/i.exec(cleaned)?.[1] ??
    /\b([a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?)\b/i.exec(cleaned)?.[1];
  if (host && !host.includes("@")) {
    return `https://${host.replace(/[.,;:!?]+$/, "")}`;
  }
  return null;
}

function parseNavigateCommand(
  cleaned: string,
  raw: string,
  memory?: SessionMemory,
): ParsedCommand | null {
  const zhRaw = raw.replace(/\s+/g, "");
  const wantsBack =
    cleaned === "back" ||
    cleaned === "go back" ||
    cleaned === "navigate back" ||
    zhRaw === ZH_BACK ||
    zhRaw === ZH_BACK_ALT ||
    zhRaw.includes("\u8fd4\u56de\u4e0a\u4e00\u9875");
  const wantsForward =
    cleaned === "forward" ||
    cleaned === "go forward" ||
    cleaned === "navigate forward" ||
    zhRaw === ZH_FORWARD ||
    zhRaw.includes("\u524d\u8fdb\u4e00\u9875");

  if (wantsBack || wantsForward) {
    const url = wantsBack ? memory?.previousUrl() : memory?.nextUrl();
    if (!url) {
      return {
        action: "unknown",
        target: wantsBack ? "back" : "forward",
        value: null,
        riskLevel: "low",
        requiresConfirmation: false,
        reasons: [],
      };
    }
    return {
      action: "navigate",
      target: null,
      value: null,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      parameters: { url, history: wantsBack ? "back" : "forward" },
    };
  }

  const navigateLike =
    /^(?:open|goto|go to|navigate(?: to)?|visit)\b/.test(cleaned) ||
    zhRaw.startsWith(ZH_OPEN) ||
    zhRaw.startsWith("\u524d\u5f80") ||
    zhRaw.startsWith("\u8df3\u8f6c");
  if (!navigateLike) {
    return null;
  }
  const url = extractUrl(raw, cleaned);
  if (!url) {
    return null;
  }
  return {
    action: "navigate",
    target: null,
    value: null,
    riskLevel: "low",
    requiresConfirmation: false,
    reasons: [],
    parameters: { url },
  };
}

function recoverRawSpan(raw: string, loweredSpan: string): string {
  const index = raw.toLowerCase().indexOf(loweredSpan.toLowerCase());
  if (index < 0) {
    return loweredSpan;
  }
  return raw.slice(index, index + loweredSpan.length).trim() || loweredSpan;
}

function parseSelectCommand(cleaned: string, raw: string): ParsedCommand | null {
  void cleaned;
  const source = sliceFromCommandVerb(
    raw,
    /\b(?:select|choose|pick|set)\b/i,
  );
  const fromMatch = new RegExp(
    `^(?:select|choose|pick)\\s+(.+?)\\s+${SELECT_FIELD_PREPOSITION}\\s+(.+)$`,
    "i",
  ).exec(source);
  const toMatch = fromMatch ? null : /^(?:select|choose|set)\s+(.+?)\s+to\s+(.+)$/i.exec(source);
  const swapped = /^(?:select|choose)\s+(.+?)\s+\u6362\u6210$/i.exec(source);
  if (swapped?.[1]) {
    const value = typedValue(swapped[1].trim());
    return {
      action: "select",
      target: null,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      parameters: { value, text: value },
      unresolvedSelect: true,
    };
  }

  if ((fromMatch?.[1] && fromMatch[2]) || (toMatch?.[1] && toMatch[2])) {
    const targetFirst = Boolean(toMatch);
    const first = (fromMatch?.[1] ?? toMatch?.[1] ?? "").trim();
    const second = (fromMatch?.[2] ?? toMatch?.[2] ?? "").trim();
    const target = canonicalizeTarget(stripTargetSentencePunctuation(targetFirst ? first : second).toLowerCase());
    const value = typedValue(targetFirst ? second : first, target);
    return {
      action: "select",
      target,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      parameters: { value, text: value },
    };
  }

  const zhSelect =
    /^\u9009\u62e9\s*(.+?)\s*(?:\u4e3a|\u6210)\s*(.+)$/.exec(raw.trim()) ??
    /^(?:\u5728)\s*(.+?)\s*(?:\u91cc|\u4e2d)(?:\u9009\u62e9|\u9009)\s*(.+)$/.exec(raw.trim()) ??
    /^(?:\u628a|\u5c06)\s*(.+?)\s*(?:\u9009\u6210|\u8bbe\u4e3a|\u9009\u4e3a|\u6539\u6210|\u6362\u6210)\s*(.+)$/.exec(raw.trim()) ??
    /^(.+?)\s*(?:\u6362\u6210|\u6539\u6210)\s*(.+)$/.exec(raw.trim());
  if (
    zhSelect?.[1] &&
    zhSelect[2] &&
    (raw.includes(ZH_SELECT) || raw.includes("\u9009") || raw.includes("\u6362\u6210") || raw.includes("\u6539\u6210"))
  ) {
    const target = canonicalizeTarget(stripTargetSentencePunctuation(zhSelect[1].replace(/^\u5728/, "").trim()));
    const value = typedValue(zhSelect[2].trim(), target);
    return {
      action: "select",
      target,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      parameters: { value, text: value },
    };
  }

  const bare = /^(?:select|choose)\s+(.+)$/i.exec(stripLeadingFillersOnly(raw));
  const zhBare = /^\u9009\u62e9\s*(.+)$/.exec(raw.trim());
  const bareValue = bare?.[1]?.trim() ?? zhBare?.[1]?.trim();
  if (bareValue) {
    const value = typedValue(recoverRawSpan(raw, bareValue));
    return {
      action: "select",
      target: null,
      value,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
      parameters: { value, text: value },
      unresolvedSelect: true,
    };
  }

  return null;
}

function clickCommand(
  targetRaw: string,
  raw: string,
  extras: Pick<ParsedCommand, "parameters"> = {},
): ParsedCommand {
  const ordinal = extractClickOrdinal(targetRaw, raw);
  const remainder = ordinal?.remainder || targetRaw;
  const canonical = canonicalizeTarget(remainder || targetRaw);
  const highRisk = isHighRiskTarget(canonical, raw);
  return {
    action: "click",
    target: canonical,
    value: null,
    riskLevel: highRisk ? "high" : "low",
    requiresConfirmation: highRisk,
    reasons: highRisk ? ["high-risk click"] : [],
    ordinal: ordinal?.ordinal,
    ...(extras.parameters ? { parameters: extras.parameters } : {}),
  };
}

function parseToggleCommand(cleaned: string, raw: string): ParsedCommand | null {
  const source = stripUtteranceEdges(raw);
  const onMatch =
    /^(?:turn on|flip on|enable|switch on|check)\s+(?:the\s+)?(.+?)(?:\s+box)?$/i.exec(source) ??
    /^(?:check)\s+(?:the\s+)?(.+)$/i.exec(cleaned);
  if (onMatch?.[1]) {
    return clickCommand(onMatch[1].replace(/\bbox\b/gi, " ").trim(), raw, {
      parameters: { desiredChecked: true },
    });
  }
  const offMatch =
    /^(?:turn off|flip off|disable|switch off|uncheck)\s+(?:the\s+)?(.+?)(?:\s+box)?$/i.exec(source);
  if (offMatch?.[1]) {
    return clickCommand(offMatch[1].replace(/\bbox\b/gi, " ").trim(), raw, {
      parameters: { desiredChecked: false },
    });
  }

  const compact = raw.replace(/\s+/g, "");
  const zhOn = new RegExp(
    `^(?:${ZH_TURN_ON}|${ZH_TURN_ON_TRAD}|\\u6253\\u5f00|\\u52fe\\u9009)(.+)$`,
  ).exec(compact);
  if (zhOn?.[1]) {
    const prefix = compact.startsWith("\u6253\u5f00")
      ? "\u6253\u5f00"
      : compact.startsWith(ZH_TURN_ON_TRAD)
        ? ZH_TURN_ON_TRAD
        : compact.startsWith(ZH_TURN_ON)
          ? ZH_TURN_ON
          : "\u52fe\u9009";
    const rawIndex = raw.indexOf(prefix);
    const target = (rawIndex >= 0 ? raw.slice(rawIndex + prefix.length) : zhOn[1]).trim();
    if (compact.startsWith("\u6253\u5f00") && /https?:\/\//i.test(raw)) {
      return null;
    }
    return clickCommand(target, raw, { parameters: { desiredChecked: true } });
  }
  const zhOff = /^(?:\u5173\u95ed|\u53d6\u6d88\u52fe\u9009)(.+)$/.exec(compact);
  if (zhOff?.[1]) {
    const prefix = compact.startsWith("\u53d6\u6d88\u52fe\u9009") ? "\u53d6\u6d88\u52fe\u9009" : "\u5173\u95ed";
    const rawIndex = raw.indexOf(prefix);
    const target = (rawIndex >= 0 ? raw.slice(rawIndex + prefix.length) : zhOff[1]).trim();
    return clickCommand(target, raw, { parameters: { desiredChecked: false } });
  }
  return null;
}

export function parseCommand(cleaned: string, raw: string, memory?: SessionMemory): ParsedCommand {
  const spoken = preprocessSpokenUtterance(raw);
  const spokenCleaned = cleanUtterance(spoken);
  const effectiveRaw = spoken.length > 0 ? spoken : raw;
  const effectiveCleaned = spokenCleaned.length > 0 ? spokenCleaned : cleaned;
  const zhRaw = effectiveRaw.replace(/\s+/g, "");
  const resolution = classifySpokenResolution(effectiveRaw);
  if (resolution === "cancel" || effectiveCleaned === "cancel" || isCancelUtterance(raw) || isCancelUtterance(effectiveRaw)) {
    return {
      action: "cancel",
      target: null,
      value: null,
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    };
  }

  const screenshot = parseScreenshotCommand(effectiveCleaned, effectiveRaw);
  if (screenshot) {
    return screenshot;
  }

  const scroll = parseScrollCommand(effectiveCleaned, effectiveRaw);
  if (scroll) {
    return scroll;
  }

  const navigate = parseNavigateCommand(effectiveCleaned, effectiveRaw, memory);
  if (navigate) {
    return navigate;
  }

  const selected = parseSelectCommand(effectiveCleaned, effectiveRaw);
  if (selected) {
    return selected;
  }

  const typed = parseTypeCommand(effectiveCleaned, effectiveRaw);
  if (typed) {
    return typed;
  }

  const toggled = parseToggleCommand(effectiveCleaned, effectiveRaw);
  if (toggled) {
    return toggled;
  }

  const clickTarget = extractClickTarget(effectiveCleaned, effectiveRaw);
  if (clickTarget) {
    const dismiss =
      /^(?:the\s+)?(?:dialog|modal|popup)$/i.test(clickTarget) &&
      (/\b(?:close|dismiss)\b/i.test(effectiveRaw) || effectiveRaw.includes("\u5173\u6389") || effectiveRaw.includes("\u5173\u95ed"));
    return clickCommand(dismiss ? "Close Dialog" : clickTarget, effectiveRaw);
  }

  const bareLabel = extractBareLabelClick(effectiveCleaned, effectiveRaw);
  if (bareLabel) {
    return clickCommand(bareLabel, effectiveRaw);
  }

  if (effectiveCleaned.includes("delete") || zhRaw.includes(ZH_DELETE)) {
    return {
      action: "click",
      target: "Delete",
      value: null,
      riskLevel: "high",
      requiresConfirmation: true,
      reasons: ["destructive delete"],
    };
  }

  if (effectiveCleaned.includes("checkout") || zhRaw.includes(ZH_CHECKOUT)) {
    return {
      action: "click",
      target: "Checkout",
      value: null,
      riskLevel: "high",
      requiresConfirmation: true,
      reasons: ["high-risk checkout"],
    };
  }

  if (effectiveCleaned === "submit" || zhRaw === ZH_SUBMIT || effectiveCleaned === "click submit") {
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
    target: effectiveCleaned.length > 0 ? effectiveCleaned : raw,
    value: null,
    riskLevel: "low",
    requiresConfirmation: false,
    reasons: [],
  };
}

function roleHintFor(action: ActionVerb, target?: string | null): string | undefined {
  if (action === "type") {
    return (target ?? "").trim().toLowerCase() === "search" ? "searchbox" : "textbox";
  }
  if (action === "click") {
    return "button";
  }
  if (action === "select") {
    return "combobox";
  }
  return undefined;
}

export interface SdkIntentNormalizerOptions {
  captureSnapshot?: () => Promise<DOMSnapshot | null>;
}

export function createSdkIntentNormalizer(
  memory: SessionMemory,
  options: SdkIntentNormalizerOptions = {},
): IntentNormalizer {
  return {
    async normalize(input: VoiceInput, _context: PluginContext): Promise<IntentIR> {
      const raw = input.transcript.raw;
      const spoken = preprocessSpokenUtterance(raw);
      const cleaned = cleanUtterance(spoken || input.transcript.normalized || raw);
      const locale = input.locale;
      const repair = isRepairFollowUp(raw) ? parseRepairHint(raw) : null;
      const last = memory.lastTurn;

      let parsed = parseCommand(cleaned, raw, memory);
      const explicitSearchType =
        parsed.action === "type" &&
        !parsed.unresolvedSelect &&
        (parsed.target ?? "").trim().toLowerCase() === "search";
      const preferSearchbox = parsed.action === "type" && (parsed.target ?? "").trim().toLowerCase() === "search";
      if (parsed.unresolvedSelect || explicitSearchType) {
        let snapshot: DOMSnapshot | null = null;
        try {
          snapshot = (await options.captureSnapshot?.()) ?? null;
        } catch {
          snapshot = null;
        }
        if (parsed.action === "type" && explicitSearchType) {
          const resolvedType = resolveBareTypeTarget(snapshot, "Search");
          if (resolvedType.target) {
            parsed = {
              ...parsed,
              target: resolvedType.target,
            };
          }
        } else if (parsed.action === "type") {
          const concatenated = splitConcatenatedFieldValue(snapshot, parsed.target ?? parsed.value ?? "");
          if (concatenated) {
            parsed = {
              ...parsed,
              target: concatenated.target,
              value: concatenated.value,
              unresolvedSelect: false,
            };
          } else {
            const resolvedType = resolveBareTypeTarget(snapshot, parsed.target ?? "Search");
            if (resolvedType.target) {
              parsed = {
                ...parsed,
                target: resolvedType.target,
                unresolvedSelect: false,
              };
            } else {
              parsed = {
                ...parsed,
                action: "unknown",
                target: resolvedType.clarification ?? parsed.value,
                unresolvedSelect: false,
                clarification: resolvedType.clarification ?? "Name the field to type into.",
                reasons: [resolvedType.clarification ?? "Name the field to type into."],
              };
            }
          }
        } else {
          const resolved = resolveBareSelectTarget(snapshot, parsed.value ?? "");
          if (resolved.target) {
            parsed = {
              ...parsed,
              target: resolved.target,
              unresolvedSelect: false,
            };
          } else {
            parsed = {
              ...parsed,
              action: "unknown",
              target: resolved.clarification ?? parsed.value,
              unresolvedSelect: false,
              clarification: resolved.clarification ?? "Name the dropdown to select from.",
              reasons: [resolved.clarification ?? "Name the dropdown to select from."],
            };
          }
        }
      }
      // DOM-grounded recovery for bare tab names, partially misheard switching
      // verbs, and field-first Chinese dictation.
      const bareChineseClick =
        parsed.action === "click" &&
        parsed.target !== null &&
        extractBareLabelClick(cleaned, spoken || raw) === parsed.target;
      if (!repair && (parsed.action === "unknown" || bareChineseClick)) {
        let snapshot: DOMSnapshot | null = null;
        try {
          snapshot = (await options.captureSnapshot?.()) ?? null;
        } catch {
          snapshot = null;
        }
        const recovered = resolveDomCommandFallback(spoken || raw, snapshot);
        if (recovered) {
          parsed = recovered;
        }
      }

      if (
        repair &&
        last &&
        (last.failClosedReason === "AMBIGUOUS_DUPLICATE_NAME" || last.state === "rejected") &&
        last.target
      ) {
        parsed = {
          action: last.action === "unknown" ? "click" : last.action,
          target: last.target,
          value: last.value,
          riskLevel: last.riskLevel,
          requiresConfirmation: last.requiresConfirmation,
          reasons: last.requiresConfirmation ? ["repaired high-risk target"] : [],
          ordinal: repair.ordinal,
          spatialHint: repair.spatialHint,
        };
      }

      const pageLevel =
        parsed.action === "navigate" ||
        parsed.action === "screenshot" ||
        (parsed.action === "scroll" && (parsed.target === null || parsed.target === "page"));
      const target =
        parsed.action === "cancel"
          ? null
          : pageLevel
            ? parsed.target
              ? targetDescriptor(parsed.target, locale)
              : parsed.action === "scroll"
                ? targetDescriptor("page", locale)
                : null
            : parsed.action === "unknown"
              ? parsed.target
                ? targetDescriptor(parsed.target, locale)
                : null
              : parsed.target
                ? targetDescriptor(
                    parsed.target,
                    locale,
                    roleHintFor(parsed.action, preferSearchbox ? "Search" : parsed.target),
                    parsed,
                  )
                : parsed.action === "scroll"
                  ? targetDescriptor("page", locale)
                  : null;

      const parameters: IntentIR["parameters"] = { ...(parsed.parameters ?? {}) };
      if (parsed.value) {
        parameters.text = parsed.value;
        if (parsed.action === "select") {
          parameters.value = parsed.value;
        }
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
