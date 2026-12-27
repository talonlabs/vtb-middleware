import { classifyHighRiskAction } from "@talonlabs/core";
import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";
import { normalizeSpokenDictation } from "./dictation.js";
import type { ParsedCommand } from "./intent-normalizer.js";

function key(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.!?,\u3002\uff01\uff1f\uff0c]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

function label(element: InteractiveElement): string {
  return (element.accessibleName || element.text || element.attributes["aria-label"] || "").trim();
}

export const NEGATED_UTTERANCE =
  /\b(?:don't|dont|do not|never|not|no|stop|cancel|without)\b|\u4e0d\u8981|\u522b|\u53d6\u6d88|\u505c\u6b62|\u65e0\u9700|\u7121\u9700/iu;

function uniqueTab(snapshot: DOMSnapshot, spoken: string): InteractiveElement | null {
  const wanted = key(spoken).replace(/\s+(?:tab|\u6807\u7b7e|\u6a19\u7c64)$/u, "");
  if (!wanted) {
    return null;
  }
  const matches = snapshot.elements.filter(
    (element) => element.visible && key(label(element)) === wanted,
  );
  if (matches.length !== 1) {
    return null;
  }
  const match = matches[0]!;
  if (!match.enabled || match.role.toLowerCase() !== "tab") {
    return null;
  }
  if (
    match.attributes["data-high-risk"] === "true" ||
    classifyHighRiskAction(label(match)).highRisk
  ) {
    return null;
  }
  return match;
}

/**
 * Resolve elliptical or partially misrecognized utterances only when the live
 * page identifies one unambiguous, low-risk tab or one exact input field.
 */
export function resolveDomCommandFallback(
  raw: string,
  snapshot: DOMSnapshot | null,
): ParsedCommand | null {
  if (!snapshot) {
    return null;
  }
  const text = raw.trim();
  if (!text || text.length > 160 || NEGATED_UTTERANCE.test(text)) {
    return null;
  }

  const tabCommand = (tab: InteractiveElement): ParsedCommand => ({
    action: "click",
    target: label(tab),
    value: null,
    riskLevel: "low",
    requiresConfirmation: false,
    reasons: [],
  });

  const bare = uniqueTab(snapshot, text);
  if (bare) {
    return tabCommand(bare);
  }

  // Short directional or kana-transcribed prefixes can be ASR errors for a
  // Chinese switching verb. Require an exact, unique tab name after the prefix.
  const prefixed = /^([\u3400-\u9fff]{1,2}[\u5230\u81f3]|[\u3040-\u30ff\u30fc]{2,6})[\s,\u3001\uff0c:]+(.+)$/u.exec(text);
  if (prefixed?.[2]) {
    const tab = uniqueTab(snapshot, prefixed[2]);
    if (tab) {
      return tabCommand(tab);
    }
  }

  // Field-first dictation: "<visible field> [inside] enter <value>".
  const dictation =
    /^(.+?)[\s,\uff0c]*(?:\u91cc|\u88e1|\u4e2d)?[\s,\uff0c]*(?:\u8f93\u5165|\u8f38\u5165|\u586b\u5199|\u586b\u5beb|\u586b\u5165)[\s,\uff0c:\uff1a]*(.+)$/u.exec(
      text,
    );
  if (dictation?.[1] && dictation[2]) {
    const fieldName = key(dictation[1]);
    const fields = snapshot.elements.filter((element) => {
      const role = element.role.toLowerCase();
      return (
        element.visible &&
        element.enabled &&
        (role === "textbox" || role === "searchbox") &&
        key(label(element)) === fieldName
      );
    });
    if (fields.length === 1) {
      const field = fields[0]!;
      const target = label(field);
      const value = normalizeSpokenDictation(
        dictation[2].replace(/[.\u3002]+$/u, "").trim(),
        target,
      );
      if (value) {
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
  }
  return null;
}
