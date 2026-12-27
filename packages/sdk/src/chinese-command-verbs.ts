/**
 * Canonicalize leading Chinese UI command verbs across simplified, traditional,
 * and mixed-script ASR output. Only the command prefix is rewritten; targets
 * and dictated values are preserved.
 */
const VERB_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ["\u53d6\u6d88\u52fe\u9078", "\u53d6\u6d88\u52fe\u9009"],
  ["\u53d6\u6d88\u9009\u4e2d", "\u53d6\u6d88\u52fe\u9009"],
  ["\u53d6\u6d88\u9078\u4e2d", "\u53d6\u6d88\u52fe\u9009"],
  ["\u53d6\u6d88\u6253\u52fe", "\u53d6\u6d88\u52fe\u9009"],
  ["\u52fe\u9078", "\u52fe\u9009"],
  ["\u9009\u4e2d", "\u52fe\u9009"],
  ["\u9078\u4e2d", "\u52fe\u9009"],
  ["\u52fe\u4e0a", "\u52fe\u9009"],
  ["\u6253\u52fe", "\u52fe\u9009"],
  ["\u5207\u6362\u5230", "\u5207\u5230"],
  ["\u5207\u63db\u5230", "\u5207\u5230"],
  ["\u5207\u6362\u81f3", "\u5207\u5230"],
  ["\u5207\u63db\u81f3", "\u5207\u5230"],
  ["\u5207\u81f3", "\u5207\u5230"],
  ["\u8df3\u8f6c\u5230", "\u5207\u5230"],
  ["\u8df3\u8f49\u5230", "\u5207\u5230"],
  ["\u8df3\u8f6c\u81f3", "\u5207\u5230"],
  ["\u8df3\u8f49\u81f3", "\u5207\u5230"],
  ["\u8f6c\u5230", "\u5207\u5230"],
  ["\u8f49\u5230", "\u5207\u5230"],
  ["\u5f00\u555f", "\u5f00\u542f"],
  ["\u958b\u555f", "\u5f00\u542f"],
  ["\u6253\u958b", "\u6253\u5f00"],
  ["\u95dc\u9589", "\u5173\u95ed"],
  ["\u9078\u64c7", "\u9009\u62e9"],
  ["\u9032\u5165", "\u8fdb\u5165"],
  ["\u9ede\u4e00\u4e0b", "\u70b9\u4e00\u4e0b"],
];

const CANONICAL_VERBS = [
  "\u53d6\u6d88\u52fe\u9009",
  "\u52fe\u9009",
  "\u5207\u5230",
  "\u5f00\u542f",
  "\u6253\u5f00",
  "\u5173\u95ed",
  "\u9009\u62e9",
  "\u8fdb\u5165",
  "\u70b9\u51fb",
  "\u9ede\u64ca",
  "\u70b9\u4e00\u4e0b",
  "\u8df3\u5230",
];

export function canonicalizeChineseCommandVerb(text: string): string {
  const current = text.trim();
  for (const [alias, canonical] of VERB_ALIASES) {
    if (current.startsWith(alias)) {
      const rest = current.slice(alias.length).replace(/^[\s:\uff1a\u3001,\uff0c]+/u, "");
      if (rest.length > 0) {
        return canonical + " " + (rest.replace(/[.\u3002!\uff01]+$/u, "").trim() || rest);
      }
      return current;
    }
  }
  for (const verb of CANONICAL_VERBS) {
    if (current.startsWith(verb)) {
      const rest = current.slice(verb.length).replace(/^[\s:\uff1a\u3001,\uff0c]+/u, "");
      if (rest.length > 0) {
        // Remove only sentence-final punctuation from navigation/toggle targets.
        const target = rest.replace(/[.\u3002!\uff01]+$/u, "").trim();
        return verb + " " + (target || rest);
      }
    }
  }
  return text;
}
