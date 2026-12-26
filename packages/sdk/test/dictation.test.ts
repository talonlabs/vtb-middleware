import { afterEach, describe, expect, it } from "vitest";
import { createVoiceBrowser, normalizeSpokenDictation, type VoiceBrowser } from "../src/index.ts";
import { DEFAULT_SDK_PAGE } from "../src/default-page.ts";
import { createMockBrowser } from "./helpers.ts";

const ZH_TYPE_LOOK_AT_THIS =
  "\u5728 Message \u6846\u91cc\u8f93\u5165 look at this";
const ZH_FILL_NOTE_WITH_DOT =
  "\u628a Message \u586b\u5199\u4e3a version dot two";

describe("@talonlabs/sdk scoped spoken dictation", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("keeps ordinary English prose tokens literal", () => {
    expect(normalizeSpokenDictation("look at this")).toBe("look at this");
    expect(normalizeSpokenDictation("version dot two")).toBe("version dot two");
    expect(normalizeSpokenDictation("two plus two")).toBe("two plus two");
    expect(normalizeSpokenDictation("first dash second")).toBe("first dash second");
    expect(normalizeSpokenDictation("snake underscore case")).toBe("snake underscore case");
  });

  it("normalizes spoken email dictation when the value forms an email", () => {
    expect(normalizeSpokenDictation("bob at example dot com")).toBe("bob@example.com");
    expect(normalizeSpokenDictation("alice plus test at acme dot io")).toBe("alice+test@acme.io");
    expect(normalizeSpokenDictation("jane dash doe at example dot com")).toBe("jane-doe@example.com");
    expect(normalizeSpokenDictation("bob underscore ops at example dot com")).toBe(
      "bob_ops@example.com",
    );
  });

  it("keeps ordinary email-field phrases literal unless they form an email", () => {
    expect(normalizeSpokenDictation("look at this", "Email")).toBe("look at this");
    expect(normalizeSpokenDictation("meet me at noon", "Email")).toBe("meet me at noon");
    expect(normalizeSpokenDictation("bob at example", "Email")).toBe("bob at example");
    expect(normalizeSpokenDictation("bob at example dot com", "Email")).toBe("bob@example.com");
  });

  it("types ordinary note text without rewriting at/dot/plus/dash/underscore", async () => {
    browser = await createMockBrowser();

    const lookAt = await browser.speak("fill Message with look at this");
    expect(lookAt.state).toBe("completed");
    expect(lookAt.intent?.parameters.text).toBe("look at this");

    const version = await browser.speak("fill Message with version dot two");
    expect(version.intent?.parameters.text).toBe("version dot two");

    const plus = await browser.speak("type two plus two into Query");
    expect(plus.intent?.parameters.text).toBe("two plus two");

    const dash = await browser.speak("fill Query with first dash second");
    expect(dash.intent?.parameters.text).toBe("first dash second");

    const underscore = await browser.speak("fill Message with snake underscore case");
    expect(underscore.intent?.parameters.text).toBe("snake underscore case");
  });

  it("keeps Chinese and mixed note text literal when it contains English dictation tokens", async () => {
    browser = await createMockBrowser();
    const mixed = await browser.speak(ZH_TYPE_LOOK_AT_THIS);
    expect(mixed.state).toBe("completed");
    expect(mixed.intent?.parameters.text).toBe("look at this");

    const dotted = await browser.speak(ZH_FILL_NOTE_WITH_DOT);
    expect(dotted.intent?.parameters.text).toBe("version dot two");
  });

  it("still normalizes spoken emails typed into Email", async () => {
    browser = await createMockBrowser();
    const bob = await browser.speak("fill Email with bob at example dot com");
    expect(bob.state).toBe("completed");
    expect(bob.intent?.parameters.text).toBe("bob@example.com");

    const alice = await browser.speak("type alice plus test at acme dot io into Email");
    expect(alice.state).toBe("completed");
    expect(alice.intent?.parameters.text).toBe("alice+test@acme.io");

    const prose = await browser.speak("fill Email with look at this");
    expect(prose.state).toBe("completed");
    expect(prose.intent?.parameters.text).toBe("look at this");

    const noon = await browser.speak("fill Email with meet me at noon");
    expect(noon.intent?.parameters.text).toBe("meet me at noon");
  });

  it("does not rewrite look at this when the utterance names Notes", async () => {
    browser = await createVoiceBrowser({
      sessionId: "sess_notes_dictation",
      mock: {
        page: {
          ...structuredClone(DEFAULT_SDK_PAGE),
          elements: [
            ...structuredClone(DEFAULT_SDK_PAGE).elements,
            {
              elementId: "el_notes",
              fingerprint: "fp_notes",
              role: "textbox",
              accessibleName: "Notes",
              text: "",
              tagName: "textarea",
              attributes: { id: "notes" },
              boundingBox: { x: 24, y: 420, width: 280, height: 72 },
              visible: true,
              enabled: true,
              focused: false,
              value: "",
            },
          ],
        },
      },
    });

    const typed = await browser.speak("type look at this in Notes");
    expect(typed.intent?.action).toBe("type");
    expect(typed.intent?.target?.normalized).toBe("notes");
    expect(typed.intent?.parameters.text).toBe("look at this");
  });
});
