import { describe, expect, it } from "vitest";
import { cleanTargetHint, matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

const ZH_SUBMIT = "\u63d0\u4ea4";
const ZH_SEARCH = "\u641c\u7d22";
const ZH_EMAIL = "\u90ae\u7bb1";
const ZH_CHECKOUT = "\u7ed3\u8d26";
const ZH_CART = "\u52a0\u5165\u8d2d\u7269\u8f66";
const ZH_LOGIN = "\u767b\u5f55";
const ZH_CLICK = "\u70b9\u51fb";
const ZH_HELP_ME = "\u5e2e\u6211";
const ZH_FILLER_THAT = "\u90a3\u4e2a";
const ZH_FILLER_MM = "\u55ef";
const ZH_SEND = "\u53d1\u9001";
const ZH_PASSWORD = "\u5bc6\u7801";
const ZH_PASSCODE = "\u53e3\u4ee4";

function clickHint(raw: string, locale: "en" | "zh" | "mixed", crossLingual: boolean) {
  return intent({
    target: {
      raw,
      normalized: raw,
      locale,
      roleHint: "button",
      nameHint: raw,
      crossLingual,
    },
    language: {
      locale,
      detectedLanguages: locale === "mixed" ? ["zh", "en"] : locale === "zh" ? ["zh"] : ["en"],
      codeSwitching: locale === "mixed",
      rawText: raw,
      normalizedText: raw,
    },
  });
}

describe("ASR-resilient target hint cleaning", () => {
  it("strips English hesitation fillers, polite wrappers, and trailing corrections", () => {
    expect(cleanTargetHint("um uh Login please")).toBe("login");
    expect(cleanTargetHint("wait Checkout I mean")).toBe("checkout");
    expect(cleanTargetHint("hmm Search like now")).toBe("search");
    expect(cleanTargetHint("click click Submit")).toBe("submit");
  });

  it("strips Chinese hesitation fillers and polite wrappers", () => {
    expect(cleanTargetHint(`${ZH_FILLER_MM} ${ZH_FILLER_THAT} ${ZH_SEARCH}`)).toBe(ZH_SEARCH);
    expect(cleanTargetHint(`${ZH_HELP_ME} ${ZH_CLICK} ${ZH_SUBMIT}`)).toBe(ZH_SUBMIT);
  });

  it("normalizes ASR punctuation and surrounding whitespace", () => {
    expect(cleanTargetHint("  Search??  ")).toBe("search");
    expect(cleanTargetHint(`  ${ZH_CHECKOUT}\u3002\u3002  `)).toBe(ZH_CHECKOUT);
  });
});

describe("noisy ASR matching", () => {
  const englishPage = snapshot([
    element({ elementId: "el_login", accessibleName: "Login" }),
    element({ elementId: "el_search", accessibleName: "Search" }),
    element({ elementId: "el_submit", accessibleName: "Submit" }),
    element({ elementId: "el_checkout", accessibleName: "Checkout" }),
    element({ elementId: "el_cart", accessibleName: "Add to Cart" }),
    element({
      elementId: "el_email",
      accessibleName: "Email",
      role: "textbox",
      tagName: "input",
    }),
    element({
      elementId: "el_password",
      accessibleName: "Password",
      role: "textbox",
      tagName: "input",
    }),
    element({ elementId: "el_help", accessibleName: "Help" }),
  ]);

  it("executes hesitation-filled English and Chinese hints", () => {
    const english = matchIntent(clickHint("um uh Login please", "en", false), englishPage);
    expect(english.decision).toBe("execute");
    expect(english.selectedCandidate?.elementId).toBe("el_login");

    const chinesePage = snapshot([
      element({
        elementId: "el_search_zh",
        accessibleName: ZH_SEARCH,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
      element({
        elementId: "el_submit_zh",
        accessibleName: ZH_SUBMIT,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
    ]);
    const chinese = matchIntent(
      clickHint(`${ZH_FILLER_THAT} ${ZH_SEARCH}`, "zh", false),
      chinesePage,
    );
    expect(chinese.decision).toBe("execute");
    expect(chinese.selectedCandidate?.elementId).toBe("el_search_zh");
  });

  it("matches colloquial English and Chinese paraphrases", () => {
    const query = matchIntent(clickHint("query", "en", false), englishPage);
    expect(query.decision).toBe("execute");
    expect(query.selectedCandidate?.elementId).toBe("el_search");

    const purchase = matchIntent(clickHint("complete purchase", "en", false), englishPage);
    expect(purchase.decision).toBe("execute");
    expect(purchase.selectedCandidate?.elementId).toBe("el_checkout");

    const bag = matchIntent(clickHint("add to bag", "en", false), englishPage);
    expect(bag.decision).toBe("execute");
    expect(bag.selectedCandidate?.elementId).toBe("el_cart");

    const send = matchIntent(clickHint(ZH_SEND, "zh", true), englishPage);
    expect(send.decision).toBe("execute");
    expect(send.selectedCandidate?.elementId).toBe("el_submit");

    const passcode = matchIntent(
      intent({
        action: "type",
        target: {
          raw: ZH_PASSCODE,
          normalized: ZH_PASSCODE,
          locale: "zh",
          roleHint: "textbox",
          nameHint: ZH_PASSCODE,
          crossLingual: true,
        },
      }),
      englishPage,
    );
    expect(passcode.decision).toBe("execute");
    expect(passcode.selectedCandidate?.elementId).toBe("el_password");
  });

  it("matches ASR punctuation and whitespace variants", () => {
    const punctuated = matchIntent(clickHint("  SEARCH??  ", "en", false), englishPage);
    expect(punctuated.decision).toBe("execute");
    expect(punctuated.selectedCandidate?.elementId).toBe("el_search");

    const chinesePage = snapshot([
      element({
        elementId: "el_checkout_zh",
        accessibleName: ZH_CHECKOUT,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
      element({ elementId: "el_help", accessibleName: "Help" }),
    ]);
    const checkout = matchIntent(clickHint(`  ${ZH_CHECKOUT}\u3002\u3002  `, "zh", true), chinesePage);
    expect(checkout.decision).toBe("execute");
    expect(checkout.selectedCandidate?.elementId).toBe("el_checkout_zh");
  });

  it("matches code-switched verbs and labels across languages", () => {
    const chinesePage = snapshot([
      element({
        elementId: "el_cart_zh",
        accessibleName: ZH_CART,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
      element({
        elementId: "el_login_zh",
        accessibleName: ZH_LOGIN,
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
    ]);

    const mixedCart = matchIntent(clickHint(`${ZH_CLICK} Add to Cart`, "mixed", true), chinesePage);
    expect(mixedCart.decision).toBe("execute");
    expect(mixedCart.selectedCandidate?.elementId).toBe("el_cart_zh");

    const mixedLogin = matchIntent(clickHint(`${ZH_CLICK} sign in`, "mixed", true), chinesePage);
    expect(mixedLogin.decision).toBe("execute");
    expect(mixedLogin.selectedCandidate?.elementId).toBe("el_login_zh");

    const bilingual = snapshot([
      element({ elementId: "el_email_en", accessibleName: "Email", role: "textbox", tagName: "input" }),
      element({
        elementId: "el_email_zh",
        accessibleName: ZH_EMAIL,
        role: "textbox",
        tagName: "input",
        languageHints: { accessibleNameLocale: "zh", textLocale: "zh" },
      }),
    ]);
    const switched = matchIntent(
      intent({
        action: "type",
        target: {
          raw: `click ${ZH_EMAIL}`,
          normalized: `click ${ZH_EMAIL}`,
          locale: "mixed",
          roleHint: "textbox",
          nameHint: `click ${ZH_EMAIL}`,
          crossLingual: true,
        },
      }),
      bilingual,
    );
    expect(switched.decision).toBe("execute");
    expect(switched.selectedCandidate?.elementId).toBe("el_email_en");
  });
});

describe("ASR fail-closed negatives", () => {
  it("does not execute a filler-wrapped missing target", () => {
    const envelope = matchIntent(
      clickHint("um uh Export Archive please", "en", false),
      snapshot([
        element({ elementId: "el_help", accessibleName: "Help" }),
        element({ elementId: "el_search", accessibleName: "Search" }),
      ]),
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.selectedCandidate).toBeNull();
  });

  it("does not execute chatter that only shares a filler word", () => {
    const envelope = matchIntent(
      clickHint("what's the weather like today", "en", false),
      snapshot([
        element({ elementId: "el_help", accessibleName: "Help" }),
        element({ elementId: "el_search", accessibleName: "Search" }),
      ]),
    );
    expect(envelope.decision).not.toBe("execute");
  });

  it("still fail-closes duplicate names after ASR cleaning", () => {
    const envelope = matchIntent(
      clickHint("um uh Save please", "en", false),
      snapshot([
        element({ elementId: "el_save_a", accessibleName: "Save" }),
        element({ elementId: "el_save_b", accessibleName: "Save" }),
        element({ elementId: "el_help", accessibleName: "Help" }),
      ]),
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });

  it("keeps high-risk confirmation after colloquial paraphrases", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "complete purchase",
          normalized: "complete purchase",
          locale: "en",
          roleHint: "button",
          nameHint: "complete purchase",
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      snapshot([
        element({ elementId: "el_checkout", accessibleName: "Checkout" }),
        element({ elementId: "el_help", accessibleName: "Help" }),
      ]),
    );
    expect(envelope.decision).toBe("confirm");
    expect(envelope.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(envelope.selectedCandidate?.elementId).toBe("el_checkout");
  });

  it("does not treat a password field label as a missing-target false execution", () => {
    const envelope = matchIntent(
      intent({
        action: "type",
        target: {
          raw: ZH_PASSWORD,
          normalized: ZH_PASSWORD,
          locale: "zh",
          roleHint: "textbox",
          nameHint: ZH_PASSWORD,
          crossLingual: true,
        },
      }),
      snapshot([
        element({ elementId: "el_help", accessibleName: "Help" }),
        element({ elementId: "el_search", accessibleName: "Search" }),
      ]),
    );
    expect(envelope.decision).not.toBe("execute");
  });
});
