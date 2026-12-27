import type { AsrFallbackPolicy } from "@talonlabs/voice-io";
import { buildBilingualFallbackPrompt, isFallbackPromptEcho } from "./asr-context-prompt.js";
import { NEGATED_UTTERANCE } from "./dom-command-fallback.js";
import { cleanUtterance, parseCommand } from "./intent-normalizer.js";
import { classifySpokenResolution, isRepairFollowUp } from "./phrases.js";
import { isCancelUtterance, preprocessSpokenUtterance } from "./spoken-language.js";

const HAN = /[\u3400-\u9fff]/u;

const EXPLICIT_COMMAND =
  /^(?:click|press|tap|hit|open|expand|close|type|enter|input|fill|put|write|select|choose|pick|set|scroll|search|look(?:\s+up)?|find|check|uncheck|turn\s+(?:on|off)|enable|disable|switch|navigate|go|goto|jump|take|capture|screenshot|delete|remove|cancel|stop|\u70b9\u51fb|\u9ede\u64ca|\u70b9\u4e00\u4e0b|\u6253\u5f00|\u8fdb\u5165|\u70b9\u8fdb\u53bb|\u5c55\u5f00|\u5207\u5230|\u8df3\u5230|\u5173\u6389|\u5173\u95ed|\u5f00\u542f|\u52fe\u9009|\u53d6\u6d88\u52fe\u9009|\u8f93\u5165|\u8f38\u5165|\u586b\u5199|\u586b\u5165|\u9009\u62e9|\u641c\u7d22|\u641c\u4e00\u4e0b|\u67e5\u627e|\u67e5\u4e00\u4e0b|\u8fd4\u56de|\u5220\u9664|\u63d0\u4ea4|\u4fdd\u5b58|\u622a\u56fe|\u6eda\u52a8|\u5411\u4e0b|\u5411\u4e0a|\u5f80\u4e0b|\u5f80\u4e0a)/iu;

function isExplicitCommand(text: string): boolean {
  const spoken = preprocessSpokenUtterance(text);
  const parsed = parseCommand(cleanUtterance(spoken), text);
  if (parsed.action === "unknown") {
    return false;
  }
  if (parsed.action === "cancel") {
    return true;
  }
  if (parsed.action === "type") {
    return true;
  }
  if (parsed.action === "select" && !parsed.unresolvedSelect) {
    return true;
  }
  return EXPLICIT_COMMAND.test(spoken);
}

function isProtected(text: string): boolean {
  return (
    classifySpokenResolution(text) !== null ||
    isCancelUtterance(text) ||
    isRepairFollowUp(text) ||
    NEGATED_UTTERANCE.test(text)
  );
}

/**
 * Short code-switched utterances are often assigned the wrong language by
 * automatic detection. Retry only unrecognized final transcripts, and accept
 * the retry only when it is an explicit command in the alternative language.
 */
export const bilingualAsrFallback: AsrFallbackPolicy = {
  promptFor: buildBilingualFallbackPrompt,
  languageFor(transcript: string, configuredLanguage?: string): string | null {
    if (!/[\p{L}\p{N}]/u.test(transcript)) {
      return configuredLanguage ?? "auto";
    }
    if (configuredLanguage || isProtected(transcript) || isExplicitCommand(transcript)) {
      return null;
    }
    return HAN.test(transcript) ? "en" : "zh";
  },
  accept(original: string, alternative: string): boolean {
    if (
      isProtected(original) ||
      isFallbackPromptEcho(alternative) ||
      !isExplicitCommand(alternative)
    ) {
      return false;
    }
    return classifySpokenResolution(alternative) !== "confirm";
  },
};
