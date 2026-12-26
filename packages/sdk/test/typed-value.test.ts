import { afterEach, describe, expect, it } from "vitest";
import { cleanUtterance, parseCommand, type VoiceBrowser } from "../src/index.ts";
import { createMockBrowser } from "./helpers.ts";

describe("@talonlabs/sdk typed-value preservation", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("preserves original typed casing for type and fill utterances", () => {
    expect(parseCommand(cleanUtterance("type SAVE20 in Promo Code"), "type SAVE20 in Promo Code").value).toBe(
      "SAVE20",
    );
    expect(parseCommand(cleanUtterance("fill Name with Alice"), "fill Name with Alice").value).toBe("Alice");
    expect(parseCommand(cleanUtterance("type Order #42 in Notes"), "type Order #42 in Notes").value).toBe(
      "Order #42",
    );
  });

  it("softens Whisper title-case drift for query-like fields without rewriting names", () => {
    expect(
      parseCommand(cleanUtterance("type Q4 Launch in workspace query"), "type Q4 Launch in workspace query").value,
    ).toBe("Q4 launch");
    expect(parseCommand(cleanUtterance("fill Name with Alice"), "fill Name with Alice").value).toBe("Alice");
  });

  it("compacts spaced spoken promo codes into uppercase tokens", () => {
    expect(parseCommand(cleanUtterance("type Ride 20 in Promo Code"), "type Ride 20 in Promo Code").value).toBe(
      "RIDE20",
    );
    const zhPromo = "\u5728Promo Code\u91cc\u8f93\u5165Ride 20";
    expect(parseCommand(cleanUtterance(zhPromo), zhPromo).value).toBe("RIDE20");
  });

  it("repairs common Q4-launch ASR confusions in query fields", () => {
    expect(
      parseCommand(cleanUtterance("type QCelunch in workspace query"), "type QCelunch in workspace query").value,
    ).toBe("Q4 launch");
  });

  it("treats and as a field preposition for multi-word descriptive targets", () => {
    expect(
      parseCommand(
        cleanUtterance("type hello and release notes panel"),
        "type hello and release notes panel",
      ),
    ).toMatchObject({
      action: "type",
      value: "hello",
      target: "release notes panel",
    });
  });

  it("keeps interior filler words that belong to the typed payload", () => {
    expect(
      parseCommand(cleanUtterance("type behind the scenes in Caption"), "type behind the scenes in Caption")
        .value,
    ).toBe("behind the scenes");
  });

  it("preserves trailing typed punctuation in English and Chinese type commands", () => {
    expect(
      parseCommand(cleanUtterance("type SuperSecretPassword! in Password"), "type SuperSecretPassword! in Password")
        .value,
    ).toBe("SuperSecretPassword!");
    const zhTyped = "\u5728Password\u91cc\u8f93\u5165SuperSecretPassword!";
    expect(parseCommand(cleanUtterance(zhTyped), zhTyped).value).toBe("SuperSecretPassword!");
  });

  it("still matches type targets case-insensitively", async () => {
    browser = await createMockBrowser();
    const typed = await browser.speak("type SAVE20 into Query");
    expect(typed.intent?.action).toBe("type");
    expect(typed.intent?.parameters.text).toBe("SAVE20");
    expect(typed.state).toBe("completed");
  });
});
