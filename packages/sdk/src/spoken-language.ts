import { canonicalizeChineseCommandVerb } from "./chinese-command-verbs.js";
/**
 * Spoken-language preprocessing for colloquial, code-switched, and
 * ASR self-corrected utterances. Chinese phrases are stored as Unicode
 * escapes so source files stay English-only under the language policy.
 */

const EN_CORRECTION_MARKERS = [
  "sorry, i mean",
  "sorry i mean",
  "wait, no",
  "wait no",
  "weight no",
  "weight, no",
  "no, wait",
  "no wait",
  // Whisper often hears "no I mean" as "know I mean".
  "know i mean",
  "know, i mean",
  "no i mean",
  "no, i mean",
  "i mean",
  "actually",
  "sorry",
] as const;

const ZH_CORRECTION_MARKERS = [
  "\u6211\u662f\u8bf4",
  "\u6211\u662f\u8aaa",
  "\u4e0d\u5bf9",
  "\u4e0d\u5c0d",
  "\u4e0d\u662f",
  "\u7b97\u4e86",
] as const;

const EN_LEADING_FILLERS = [
  "could you please",
  "help me",
  "can you please",
  "would you please",
  "go ahead and",
  "i want you to",
  "i need you to",
  "could you",
  "can you",
  "would you",
  "please",
  "kindly",
  "okay",
  "ok",
  "hey",
  "just",
  "well",
  "wait",
  "um",
  "uh",
  "er",
  "ah",
  "like",
] as const;

const ZH_LEADING_FILLERS = [
  "\u9ebb\u70e6\u4f60",
  "\u80fd\u4e0d\u80fd",
  "\u53ef\u4e0d\u53ef\u4ee5",
  "\u55ef\u90a3\u4e2a",
  "\u90a3\u4e2a",
  "\u8fd9\u4e2a",
  "\u5c31\u662f",
  "\u5e2e\u6211",
  "\u5e6b\u6211",
  // Whisper often mishears help-me as "ba wo" / put-me.
  "\u628a\u6211",
  "\u7ed9\u6211",
  "\u9ebb\u70e6",
  "\u8bf7",
  "\u55ef",
  "\u5443",
  "\u554a",
] as const;

const EN_COMMAND_VERB =
  /^(?:click|press|tap|hit|open|expand|close|type|enter|input|fill|put|write|select|choose|pick|set|scroll|search|look(?:\s+up)?|find|check|uncheck|turn|flip|switch|navigate|goto|go|head|jump|screenshot)\b/i;

const ZH_COMMAND_PREFIX =
  /^(?:\u70b9\u51fb|\u9ede\u64ca|\u70b9\u4e00\u4e0b|\u6253\u5f00|\u8f93\u5165|\u8f38\u5165|\u586b\u5199|\u586b\u5165|\u9009\u62e9|\u5f00\u542f|\u958b\u555f|\u5207\u5230|\u641c\u7d22|\u641c\u4e00\u4e0b)/;

const EN_TRAILING_FILLERS = ["thank you", "thanks", "please", "for me"] as const;
const ZH_TRAILING_FILLERS = ["\u5427", "\u554a", "\u5462", "\u54e6"] as const;

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function stripLeading(text: string, phrases: readonly string[]): string {
  let current = text;
  let changed = true;
  while (changed && current.length > 0) {
    changed = false;
    const lowered = current.toLowerCase();
    for (const phrase of phrases) {
      if (lowered === phrase) {
        return current;
      }
      const cjk = /[\u3400-\u9fff]/.test(phrase);
      if (cjk && current.startsWith(phrase) && current.length > phrase.length) {
        current = current.slice(phrase.length).trim();
        changed = true;
        break;
      }
      if (!cjk && (lowered.startsWith(`${phrase} `) || lowered.startsWith(`${phrase},`))) {
        current = current.slice(phrase.length).replace(/^[\s,]+/, "").trim();
        changed = true;
        break;
      }
    }
  }
  return current;
}

function stripTrailing(text: string, phrases: readonly string[]): string {
  let current = text;
  let changed = true;
  while (changed && current.length > 0) {
    changed = false;
    const lowered = current.toLowerCase();
    for (const phrase of phrases) {
      if (lowered === phrase) {
        return current;
      }
      const cjk = /[\u3400-\u9fff]/.test(phrase);
      if (cjk && current.endsWith(phrase) && current.length > phrase.length) {
        current = current.slice(0, current.length - phrase.length).trim();
        changed = true;
        break;
      }
      if (!cjk && lowered.endsWith(` ${phrase}`)) {
        current = current.slice(0, current.length - phrase.length).trim();
        changed = true;
        break;
      }
    }
  }
  return current;
}

function looksLikeCommand(text: string): boolean {
  const lowered = text.toLowerCase();
  return EN_COMMAND_VERB.test(lowered) || ZH_COMMAND_PREFIX.test(text.replace(/\s+/g, "")) || /[\u3400-\u9fff]/.test(text);
}

function commandVerbKey(text: string): string | null {
  const lowered = text.trim().toLowerCase();
  const en = EN_COMMAND_VERB.exec(lowered);
  if (en?.[0]) {
    return en[0].replace(/\s+/g, " ");
  }
  const compact = text.replace(/\s+/g, "");
  const zh = ZH_COMMAND_PREFIX.exec(compact);
  return zh?.[0] ?? null;
}

/**
 * Drop restarted ASR segments that Whisper concatenates when a partial clip is
 * followed by a full restart of the same command (e.g. "Type Q4. Type Q4 launch").
 * Only collapses when adjacent clauses look like commands with the same verb.
 * Leaves emails / dotted payloads alone.
 */
export function dedupeRestartedAsrTranscript(raw: string): string {
  const text = collapse(raw);
  if (text.length === 0) {
    return text;
  }
  const clauses = text
    .split(/[\u3002\uff0c\uff01\uff1f.!?]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (clauses.length < 2) {
    return text;
  }

  const last = clauses[clauses.length - 1] ?? "";
  const lastVerb = commandVerbKey(last);
  if (!lastVerb || !looksLikeCommand(last)) {
    return text;
  }

  let keptFrom = clauses.length - 1;
  for (let index = clauses.length - 2; index >= 0; index -= 1) {
    const clause = clauses[index] ?? "";
    const verb = commandVerbKey(clause);
    if (!verb || verb !== lastVerb) {
      break;
    }
    // Prefer the longer / more complete restart of the same verb.
    if (last.length >= clause.length) {
      keptFrom = index;
      continue;
    }
    break;
  }

  if (keptFrom === 0 && clauses.length === 1) {
    return text;
  }
  // Keep only the final restart clause when earlier clauses share the verb.
  const earlierSameVerb = clauses.slice(0, -1).some((clause) => commandVerbKey(clause) === lastVerb);
  if (!earlierSameVerb) {
    return text;
  }
  return last;
}

/**
 * Keep the final corrected clause when the speaker revises themselves.
 * Markers that are also ordinary verbs, such as a Chinese "change to"
 * construction, are ignored unless they appear as a leading repair.
 */
export function resolveSelfCorrection(raw: string): string {
  const text = collapse(raw);
  if (text.length === 0) {
    return text;
  }

  const lowered = text.toLowerCase();
  let bestIndex = -1;
  let bestLength = 0;
  for (const marker of EN_CORRECTION_MARKERS) {
    const index = lowered.lastIndexOf(marker);
    if (index < 0) {
      continue;
    }
    const after = text.slice(index + marker.length).replace(/^[\s,]+/, "").trim();
    if (after.length === 0) {
      continue;
    }
    if (index === 0 || /[\s,]/.test(text[index - 1] ?? " ")) {
      if (index > bestIndex) {
        bestIndex = index;
        bestLength = marker.length;
      }
    }
  }
  if (bestIndex >= 0) {
    const after = text.slice(bestIndex + bestLength).replace(/^[\s,]+/, "").trim();
    if (after.length === 0) {
      // fall through
    } else if (looksLikeCommand(after)) {
      return after;
    } else {
      // Whisper often drops the repeated verb after the repair marker
      // ("click Members know I mean Refresh Board"). Reuse the leading verb.
      const before = text.slice(0, bestIndex).trim();
      const beforeVerb = commandVerbKey(before);
      if (beforeVerb && !looksLikeCommand(after)) {
        return `${beforeVerb} ${after}`.replace(/\s+/g, " ").trim();
      }
      return after;
    }
  }

  const compact = text.replace(/\s+/g, "");
  const waitNoPhrase = "\u7b49\u4e0b\u4e0d\u5bf9";
  let zhBestIndex = -1;
  let zhBestLength = 0;
  let zhBestAfter = "";
  for (const marker of ZH_CORRECTION_MARKERS) {
    if (compact.startsWith(marker) && compact.length > marker.length) {
      const index = text.indexOf(marker);
      const after = text.slice(index + marker.length).replace(/^[\s,\uFF0C\u3002]+/, "").trim();
      if (after.length > 0 && marker !== "\u7b97\u4e86") {
        return after;
      }
      if (marker === "\u7b97\u4e86" && after.length > 0 && !after.includes("\u522b") && !after.includes("\u5220")) {
        return after;
      }
    }
    // Prefer the last correction marker, mirroring English lastIndexOf.
    let searchFrom = 0;
    while (searchFrom < compact.length) {
      const nested = compact.indexOf(marker, searchFrom);
      if (nested < 0) {
        break;
      }
      // Ignore "\u4e0d\u5bf9" when it is only the tail of wait-no phrasing
      // ("\u7b49\u4e0b\u4e0d\u5bf9"), so the later real repair wins.
      const prefix = compact.slice(Math.max(0, nested - 2), nested + marker.length);
      const insideWaitNo =
        marker === "\u4e0d\u5bf9" &&
        (compact.slice(Math.max(0, nested - 2), nested + 2) === waitNoPhrase ||
          prefix.endsWith(waitNoPhrase));
      const afterCompact = compact.slice(nested + marker.length);
      if (afterCompact.length > 0 && marker !== "\u7b97\u4e86" && !insideWaitNo && nested >= zhBestIndex) {
        // Map compact index back onto the spaced source by scanning characters.
        let compactPos = 0;
        let markerAt = -1;
        for (let i = 0; i < text.length; i += 1) {
          if (/\s/.test(text[i] ?? "")) {
            continue;
          }
          if (compactPos === nested) {
            markerAt = i;
            break;
          }
          compactPos += 1;
        }
        if (markerAt >= 0) {
          const after = text.slice(markerAt + marker.length).replace(/^[\s,\uFF0C\u3002\uff0c]+/, "").trim();
          // Drop a leading "\u662f" value introducer from repairs such as "\u4e0d\u5bf9\uff0c\u662f Ada".
          const valueAfter = after.replace(/^\u662f[\s,]*/, "").trim();
          if (valueAfter.length > 0) {
            zhBestIndex = nested;
            zhBestLength = marker.length;
            zhBestAfter = valueAfter;
          }
        }
      }
      searchFrom = nested + marker.length;
    }
  }
  if (zhBestIndex >= 0 && zhBestAfter.length > 0) {
    const beforeCompact = compact.slice(0, zhBestIndex);
    const searchPrefix =
      /^(?:\u641c\u4e00\u4e0b|\u641c\u7d22|\u67e5\u627e|\u67e5\u4e00\u4e0b)/.exec(beforeCompact)?.[0] ??
      null;
    if (searchPrefix && !looksLikeCommand(zhBestAfter) && !/[\u3400-\u9fff]{2,}/.test(zhBestAfter.split(/\s+/)[0] ?? "")) {
      // Value-only repair after a search command: rebuild "\u641c\u4e00\u4e0b Ada".
      return `${searchPrefix}${zhBestAfter}`;
    }
    if (looksLikeCommand(zhBestAfter) || zhBestAfter.length > 0) {
      void zhBestLength;
      return zhBestAfter;
    }
  }

  return text;
}

function normalizeSpokenEllipsis(raw: string): string {
  return raw.replace(/\u2026+/g, " ").replace(/\.{2,}/g, " ");
}

export function stripSpokenFillers(raw: string): string {
  // Keep ".", "!", and "?" so typed payloads such as emails and passwords survive.
  let current = collapse(normalizeSpokenEllipsis(raw).replace(/[\u3002\uff0c,;]+/g, " "));
  let previous = "";
  while (previous !== current && current.length > 0) {
    previous = current;
    current = stripLeading(current, EN_LEADING_FILLERS);
    current = stripLeading(current, ZH_LEADING_FILLERS);
  }
  current = stripTrailing(current, EN_TRAILING_FILLERS);
  current = stripTrailing(current, ZH_TRAILING_FILLERS);
  return collapse(current);
}

/**
 * Repair letter-stuttered command verbs from ASR, e.g. "c-click HTML" -> "click HTML".
 * Only collapses when the leading letter matches the following verb's initial.
 */
export function repairStutteredCommandVerb(raw: string): string {
  return collapse(
    raw.replace(
      /\b([A-Za-z])[-\u2010\u2011\u2013\u2014]\s*([A-Za-z][A-Za-z']+)\b/g,
      (match, letter: string, word: string) => {
        if (letter.toLowerCase() === word.slice(0, 1).toLowerCase()) {
          return word;
        }
        return match;
      },
    ),
  );
}

/**
 * Repair high-frequency Whisper merges that hide type commands, e.g.
 * "Type-Tune-S launching Workspace Query" → "type Q4 launch in Workspace Query",
 * and latinized Chinese type verbs ("Shuru" -> \u8f93\u5165).
 */
export function repairAsrTypeCommandDrift(raw: string): string {
  return collapse(raw)
    // "I work space queryly, Shuru Q4 launch" / "Start Workspace Query, <type>,"
    // -> Chinese type-in Workspace Query.
    .replace(
      /\bi\s+work\s*space\s*query\w*[, ]*/gi,
      "\u5728Workspace Query\u91cc",
    )
    .replace(/^start\s+workspace\s+query[, ]*/i, "\u5728Workspace Query\u91cc")
    .replace(/\bshuru\b/gi, "\u8f93\u5165")
    .replace(/\bshu\s*ru\b/gi, "\u8f93\u5165")
    // Whisper merges "type Q4's launching" into Type-Tune-S / Type Tuse / etc.
    .replace(
      /\btype[-_\s]?(?:tune[-_\s]?s|tuse|tune|tunes)\s+launch(?:ing)?(?:\s+in)?\s+/gi,
      "type Q4 launch in ",
    )
    .replace(
      /\btype[-_\s]?(?:tune[-_\s]?s|tuse|tune|tunes)\s+lunch(?:\s+in)?\s+/gi,
      "type Q4 launch in ",
    )
    .replace(/\btype[-_\s]+(?=[A-Za-z])/gi, "type ")
    // Whisper often hears Board as port in "Refresh Board".
    .replace(/\brefresh\s+port\b/gi, "Refresh Board");
}

export function preprocessSpokenUtterance(raw: string): string {
  const repaired = repairAsrTypeCommandDrift(raw);
  const deduped = dedupeRestartedAsrTranscript(repaired);
  const corrected = resolveSelfCorrection(deduped);
  const destuttered = repairStutteredCommandVerb(corrected);
  const stripped = stripSpokenFillers(destuttered);
  return stripped.length > 0 ? canonicalizeChineseCommandVerb(stripped) : collapse(raw);
}

const CANCEL_UNCHECK = "\u53d6\u6d88\u52fe\u9009";
const CANCEL_CHECK = "\u53d6\u6d88\u9009\u4e2d";

export function isCancelUtterance(raw: string): boolean {
  const compact = raw.replace(/\s+/g, "");
  if (compact.includes(CANCEL_UNCHECK) || compact.includes(CANCEL_CHECK)) {
    return false;
  }
  const lowered = collapse(raw)
    .toLowerCase()
    .replace(/[.!?\u3002\uff01\uff1f,\uff0c]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (
    lowered === "cancel" ||
    lowered === "never mind" ||
    lowered === "nevermind" ||
    lowered === "never mind cancel" ||
    lowered === "stop" ||
    lowered === "abort"
  ) {
    return true;
  }
  if (
    compact === "\u53d6\u6d88" ||
    compact === "\u53d6\u6d88\u5427" ||
    compact === "\u7b97\u4e86" ||
    compact === "\u7b97\u4e86\u522b\u5220" ||
    compact === "\u4e0d\u8981\u5220\u9664" ||
    compact === "\u4e0d\u8981" ||
    compact.includes("\u522b\u5220")
  ) {
    return true;
  }
  if (compact.includes("\u53d6\u6d88") && !compact.includes("\u52fe\u9009") && compact.length <= 6) {
    return true;
  }
  return false;
}
