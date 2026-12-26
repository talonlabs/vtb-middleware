export type SpokenResolution = "confirm" | "cancel";

const CONFIRM_PHRASES = new Set([
  "confirm",
  "yes",
  "ok",
  "okay",
  "proceed",
  "do it",
  "\u786e\u8ba4",
  "\u786e\u5b9a",
  "\u597d",
  "\u6267\u884c",
  "\u662f",
  "\u662f\u7684",
]);

const CANCEL_PHRASES = new Set([
  "cancel",
  "no",
  "stop",
  "abort",
  "never mind",
  "nevermind",
  "\u53d6\u6d88",
  "\u7b97\u4e86",
  "\u4e0d\u8981",
  "\u505c\u6b62",
]);

export function classifySpokenResolution(utterance: string): SpokenResolution | null {
  const normalized = normalizeSpokenPhrase(utterance);
  if (CONFIRM_PHRASES.has(normalized)) {
    return "confirm";
  }
  if (CANCEL_PHRASES.has(normalized)) {
    return "cancel";
  }
  return null;
}

export function normalizeSpokenPhrase(utterance: string): string {
  return utterance
    .trim()
    .toLowerCase()
    .replace(/[.!?\u3002\uff01\uff1f,\uff0c]+$/g, "")
    .replace(/\s+/g, " ");
}

const ORDINAL_EN: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
};

const ORDINAL_ZH: Array<{ pattern: string; ordinal: number }> = [
  { pattern: "\u7b2c\u4e00\u4e2a", ordinal: 1 },
  { pattern: "\u7b2c\u4e8c\u4e2a", ordinal: 2 },
  { pattern: "\u7b2c\u4e09\u4e2a", ordinal: 3 },
  { pattern: "\u7b2c\u56db\u4e2a", ordinal: 4 },
  { pattern: "\u7b2c\u4e94\u4e2a", ordinal: 5 },
  { pattern: "\u7b2c\u4e00", ordinal: 1 },
  { pattern: "\u7b2c\u4e8c", ordinal: 2 },
];

export interface RepairHint {
  ordinal?: number;
  spatialHint?: "first" | "last" | "left" | "right" | "above" | "below";
}

export function parseRepairHint(utterance: string): RepairHint | null {
  const lowered = utterance.trim().toLowerCase();
  const compact = utterance.replace(/\s+/g, "");

  for (const [word, ordinal] of Object.entries(ORDINAL_EN)) {
    const matcher = new RegExp(`\\b${word}(?:\\s+one)?\\b`, "i");
    if (matcher.test(lowered)) {
      return {
        ordinal,
        spatialHint: word === "first" ? "first" : undefined,
      };
    }
  }

  for (const entry of ORDINAL_ZH) {
    if (compact.includes(entry.pattern) || utterance.includes(entry.pattern)) {
      return {
        ordinal: entry.ordinal,
        spatialHint: entry.ordinal === 1 ? "first" : undefined,
      };
    }
  }

  if (/\bheader\b|\btop\b/.test(lowered) || compact.includes("\u9876\u90e8") || compact.includes("\u4e0a\u9762")) {
    return { ordinal: 1, spatialHint: "first" };
  }
  if (/\bfooter\b|\bbottom\b/.test(lowered) || compact.includes("\u5e95\u90e8") || compact.includes("\u4e0b\u9762")) {
    return { spatialHint: "last" };
  }
  if (/\bleft\b/.test(lowered) || compact.includes("\u5de6\u8fb9") || compact.includes("\u5de6\u4fa7")) {
    return { spatialHint: "left" };
  }
  if (/\bright\b/.test(lowered) || compact.includes("\u53f3\u8fb9") || compact.includes("\u53f3\u4fa7")) {
    return { spatialHint: "right" };
  }

  const numeric = lowered.match(/\b(\d+)(?:st|nd|rd|th)?(?:\s+one)?\b/);
  if (numeric?.[1]) {
    return { ordinal: Number.parseInt(numeric[1], 10) };
  }

  if (
    /^(no|nope)[,.]?\s+/.test(lowered) ||
    compact.startsWith("\u4e0d\u662f") ||
    compact.startsWith("\u4e0d\u5bf9")
  ) {
    return {};
  }

  return null;
}

export function isRepairUtterance(utterance: string): boolean {
  return parseRepairHint(utterance) !== null;
}

/**
 * A repair follow-up is a short ordinal or correction, not a new command that
 * merely happens to contain a number such as "Drain node 4".
 */
export function isRepairFollowUp(utterance: string): boolean {
  const lowered = utterance.trim().toLowerCase().replace(/[.!?\u3002\uff01\uff1f]+$/g, "");
  const compact = utterance.replace(/\s+/g, "");
  if (parseRepairHint(utterance) === null) {
    return false;
  }
  if (/^(?:no|nope)[,.]?\s+/.test(lowered) || compact.startsWith("\u4e0d\u662f") || compact.startsWith("\u4e0d\u5bf9")) {
    return true;
  }
  if (/^(?:the\s+)?(?:first|second|third|fourth|fifth|\d+)(?:st|nd|rd|th)?(?:\s+one)?$/i.test(lowered)) {
    return true;
  }
  if (/^(?:\u7b2c[\u4e00\u4e8c\u4e09\u56db\u4e94](?:\u4e2a)?)$/.test(compact)) {
    return true;
  }
  return /^(?:left|right|top|bottom|header|footer)$/i.test(lowered);
}

export interface ClickOrdinal {
  ordinal: number;
  remainder: string;
}

export function extractClickOrdinal(target: string, raw: string): ClickOrdinal | null {
  const haystacks = [target, raw];
  for (const haystack of haystacks) {
    const lowered = haystack.trim().toLowerCase();
    for (const [word, ordinal] of Object.entries(ORDINAL_EN)) {
      const matcher = new RegExp(`\\b${word}\\b`, "i");
      if (matcher.test(lowered)) {
        return {
          ordinal,
          remainder: stripEnglishOrdinal(target, word),
        };
      }
    }

    const compact = haystack.replace(/\s+/g, "");
    for (const entry of ORDINAL_ZH) {
      if (compact.includes(entry.pattern) || haystack.includes(entry.pattern)) {
        return {
          ordinal: entry.ordinal,
          remainder: stripChineseOrdinal(target, entry.pattern),
        };
      }
    }

    const numeric = lowered.match(/\b(\d+)(?:st|nd|rd|th)\b/);
    if (numeric?.[1]) {
      return {
        ordinal: Number.parseInt(numeric[1], 10),
        remainder: target.replace(new RegExp(`\\b${numeric[1]}(?:st|nd|rd|th)\\b`, "i"), " ").replace(/\s+/g, " ").trim(),
      };
    }
  }
  return null;
}

function stripEnglishOrdinal(target: string, word: string): string {
  return target
    .replace(new RegExp(`\\b${word}\\b`, "ig"), " ")
    .replace(/\b(one|button|field)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripChineseOrdinal(target: string, pattern: string): string {
  return target.replace(pattern, " ").replace(/\u4e2a/g, " ").replace(/\s+/g, " ").trim();
}
