/**
 * Dedicated bilingual and code-switching fixtures.
 * Chinese text is allowed in this directory only.
 */

export const EN_CLICK_SUBMIT = {
  raw: "click the Submit button",
  normalized: "click Submit",
  locale: "en" as const,
  detectedLanguages: ["en"] as Array<"en" | "zh">,
  codeSwitching: false,
};

export const ZH_CLICK_LOGIN = {
  raw: "点击登录按钮",
  normalized: "click login button",
  locale: "zh" as const,
  detectedLanguages: ["zh"] as Array<"en" | "zh">,
  codeSwitching: false,
};

export const MIXED_CLICK_SUBMIT = {
  raw: "点一下 Submit",
  normalized: "click Submit",
  locale: "mixed" as const,
  detectedLanguages: ["zh", "en"] as Array<"en" | "zh">,
  codeSwitching: true,
};

export const MIXED_TYPE_EMAIL = {
  raw: "在 Email 框里输入 hello",
  normalized: "type hello into Email field",
  locale: "mixed" as const,
  detectedLanguages: ["zh", "en"] as Array<"en" | "zh">,
  codeSwitching: true,
};

export const CROSS_LINGUAL_TARGET = {
  raw: "Submit",
  normalized: "Submit",
  locale: "en" as const,
  queryFromChinese: "提交",
};
