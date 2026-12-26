import { afterEach, describe, expect, it } from "vitest";
import type { MockPage } from "@talonlabs/adapter-spi";
import { createVoiceBrowser, parseCommand, cleanUtterance, type VoiceBrowser } from "../src/index.ts";
import { spyExecute } from "./helpers.ts";

const ZH_CLICK_RESET = "\u70b9\u51fb\u91cd\u7f6e";
const ZH_SAVE_DRAFT = "\u4fdd\u5b58 Draft";

function pageWith(elements: MockPage["elements"]): MockPage {
  return {
    url: "https://example.test/risk",
    title: "Risk Fixture",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements,
  };
}

function button(id: string, name: string, y = 24): MockPage["elements"][number] {
  return {
    elementId: id,
    fingerprint: `fp_${id}`,
    role: "button",
    accessibleName: name,
    text: name,
    tagName: "button",
    attributes: { id },
    boundingBox: { x: 24, y, width: 120, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
  };
}

describe("@talonlabs/sdk general high-risk gating and remaining parser gaps", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("requires confirmation for reset, revoke, wire, and close-account clicks", () => {
    for (const utterance of ["click Reset", "click Revoke", "click Wire", "click Close Account"]) {
      const parsed = parseCommand(cleanUtterance(utterance), utterance);
      expect(parsed.requiresConfirmation, utterance).toBe(true);
      expect(parsed.riskLevel, utterance).toBe("high");
    }
    const zh = parseCommand(cleanUtterance(ZH_CLICK_RESET), ZH_CLICK_RESET);
    expect(zh.requiresConfirmation).toBe(true);
  });

  it("does not execute Reset until the user confirms", async () => {
    browser = await createVoiceBrowser({
      sessionId: "sess_reset_gate",
      mock: { page: pageWith([button("reset", "Reset"), button("save", "Save", 72)]) },
    });
    const calls = spyExecute(browser.adapter);
    const pending = await browser.speak("click Reset");
    expect(pending.state).toBe("awaiting_confirmation");
    expect(calls).toHaveLength(0);
    const confirmed = await browser.confirm();
    expect(confirmed.state).toBe("completed");
    expect(calls).toHaveLength(1);
  });

  it("parses select VALUE from To Account without swapping the target and value", () => {
    const parsed = parseCommand(
      cleanUtterance("select Payroll from To Account"),
      "select Payroll from To Account",
    );
    expect(parsed.action).toBe("select");
    expect(parsed.target?.toLowerCase()).toBe("to account");
    expect(parsed.value).toBe("Payroll");
  });

  it("treats a mixed Save Draft label as a click", () => {
    const parsed = parseCommand(cleanUtterance(ZH_SAVE_DRAFT), ZH_SAVE_DRAFT);
    expect(parsed.action).toBe("click");
    expect(parsed.target?.toLowerCase()).toContain("draft");
  });
});
