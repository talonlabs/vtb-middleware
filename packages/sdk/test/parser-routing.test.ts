import { afterEach, describe, expect, it } from "vitest";
import type { MockPage } from "@talonlabs/adapter-spi";
import { createVoiceBrowser, parseCommand, cleanUtterance, type VoiceBrowser } from "../src/index.ts";
import { spyExecute } from "./helpers.ts";

const ZH_SCROLL_TO_SUBMIT = "\u6eda\u52a8\u5230\u63d0\u4ea4";
const ZH_SCROLL_DOWN = "\u5411\u4e0b\u6eda\u52a8";
const ZH_SCROLL_TO_BOTTOM = "\u6eda\u52a8\u5230\u5e95\u90e8";

function pageWithControls(elements: MockPage["elements"]): MockPage {
  return {
    url: "https://example.test/routing",
    title: "Routing Fixture",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements,
  };
}

function control(
  partial: Pick<MockPage["elements"][number], "elementId" | "fingerprint" | "role" | "accessibleName" | "tagName"> &
    Partial<MockPage["elements"][number]>,
): MockPage["elements"][number] {
  return {
    text: partial.text ?? partial.accessibleName,
    visible: true,
    enabled: true,
    focused: false,
    attributes: partial.attributes ?? { id: partial.elementId },
    boundingBox: partial.boundingBox ?? { x: 24, y: 24, width: 160, height: 32 },
    ...partial,
  };
}

describe("@talonlabs/sdk parser routing for select and scroll", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("parses scroll to Submit as an element target and page scrolls as page-level", () => {
    expect(parseCommand(cleanUtterance("scroll to Submit"), "scroll to Submit")).toMatchObject({
      action: "scroll",
      target: "Submit",
    });
    expect(parseCommand(cleanUtterance("scroll down"), "scroll down")).toMatchObject({
      action: "scroll",
      target: "page",
      parameters: { direction: "down" },
    });
    expect(parseCommand(cleanUtterance("scroll to bottom"), "scroll to bottom")).toMatchObject({
      action: "scroll",
      target: "page",
      parameters: { direction: "down", amount: 100_000 },
    });
    expect(parseCommand(cleanUtterance(ZH_SCROLL_TO_SUBMIT), ZH_SCROLL_TO_SUBMIT)).toMatchObject({
      action: "scroll",
      target: "Submit",
    });
    expect(parseCommand(cleanUtterance(ZH_SCROLL_DOWN), ZH_SCROLL_DOWN)).toMatchObject({
      action: "scroll",
      target: "page",
    });
    expect(parseCommand(cleanUtterance(ZH_SCROLL_TO_BOTTOM), ZH_SCROLL_TO_BOTTOM)).toMatchObject({
      action: "scroll",
      target: "page",
    });
  });

  it("scrolls to Submit instead of blindly paging down", async () => {
    browser = await createVoiceBrowser({
      sessionId: "sess_scroll_target",
      mock: {
        page: pageWithControls([
          control({
            elementId: "el_submit",
            fingerprint: "fp_submit",
            role: "button",
            accessibleName: "Submit",
            tagName: "button",
            boundingBox: { x: 24, y: 980, width: 96, height: 32 },
          }),
        ]),
      },
    });
    const calls = spyExecute(browser.adapter);

    const targeted = await browser.speak("scroll to Submit");
    expect(targeted.state).toBe("completed");
    expect(targeted.intent?.action).toBe("scroll");
    expect(targeted.intent?.target?.normalized).toBe("Submit");
    expect(calls[0]).toMatchObject({ type: "scroll", fingerprint: "fp_submit" });

    const paged = await browser.speak("scroll down");
    expect(paged.state).toBe("completed");
    expect(paged.intent?.target?.normalized).toBe("page");
    expect(calls[1]).toMatchObject({ type: "scroll", direction: "down" });
    expect((calls[1] as { fingerprint?: string }).fingerprint).toBeUndefined();

    const bottom = await browser.speak("scroll to bottom");
    expect(bottom.intent?.target?.normalized).toBe("page");
    expect(bottom.intent?.parameters.amount).toBe(100_000);
  });

  it("resolves bare select on a page whose only dropdown is not Country", async () => {
    browser = await createVoiceBrowser({
      sessionId: "sess_single_dropdown",
      mock: {
        page: pageWithControls([
          control({
            elementId: "el_shipping",
            fingerprint: "fp_shipping",
            role: "combobox",
            accessibleName: "Shipping",
            tagName: "select",
            text: "Standard",
            value: "Standard",
            options: ["Standard", "Express"],
          }),
        ]),
      },
    });

    const selected = await browser.speak("select Express");
    expect(selected.state).toBe("completed");
    expect(selected.intent?.action).toBe("select");
    expect(selected.intent?.target?.normalized).toBe("Shipping");
    expect(selected.intent?.parameters.value).toBe("Express");
    expect(selected.result?.success).toBe(true);
  });

  it("uniquely matches a bare option across multiple dropdowns", async () => {
    browser = await createVoiceBrowser({
      sessionId: "sess_multi_dropdown_unique",
      mock: {
        page: pageWithControls([
          control({
            elementId: "el_shipping",
            fingerprint: "fp_shipping",
            role: "combobox",
            accessibleName: "Shipping",
            tagName: "select",
            text: "Standard",
            value: "Standard",
            options: ["Standard", "Express"],
          }),
          control({
            elementId: "el_language",
            fingerprint: "fp_language",
            role: "combobox",
            accessibleName: "Language",
            tagName: "select",
            text: "EN",
            value: "EN",
            options: ["EN", "ZH"],
            boundingBox: { x: 24, y: 72, width: 160, height: 32 },
          }),
        ]),
      },
    });

    const selected = await browser.speak("select Express");
    expect(selected.state).toBe("completed");
    expect(selected.intent?.target?.normalized).toBe("Shipping");
    expect(selected.intent?.parameters.value).toBe("Express");
  });

  it("asks for clarification when bare select is ambiguous and never falls back to Country", async () => {
    browser = await createVoiceBrowser({
      sessionId: "sess_multi_dropdown_ambiguous",
      mock: {
        page: pageWithControls([
          control({
            elementId: "el_shipping",
            fingerprint: "fp_shipping",
            role: "combobox",
            accessibleName: "Shipping",
            tagName: "select",
            text: "Standard",
            value: "Standard",
            options: ["Standard", "Express"],
          }),
          control({
            elementId: "el_priority",
            fingerprint: "fp_priority",
            role: "combobox",
            accessibleName: "Priority",
            tagName: "select",
            text: "Standard",
            value: "Standard",
            options: ["Standard", "Express"],
            boundingBox: { x: 24, y: 72, width: 160, height: 32 },
          }),
        ]),
      },
    });
    const calls = spyExecute(browser.adapter);

    const ambiguous = await browser.speak("select Express");
    expect(ambiguous.state).toBe("rejected");
    expect(ambiguous.intent?.target?.normalized).not.toBe("Country");
    expect(ambiguous.intent?.safety.reasons.join(" ").toLowerCase()).toContain("dropdown");
    expect(calls).toHaveLength(0);
  });
});
