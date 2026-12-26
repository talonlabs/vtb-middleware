import { afterEach, describe, expect, it } from "vitest";
import { AgentBrowserAdapter } from "@talonlabs/adapter-agent-browser";
import { CdpBrowserAdapter } from "@talonlabs/adapter-cdp";
import { PlaywrightBrowserAdapter } from "@talonlabs/adapter-playwright";
import { createVoiceBrowser, DEFAULT_SDK_PAGE, type VoiceBrowser } from "../src/index.ts";
import { FakeAgentBrowserClient } from "../../adapter-agent-browser/test/fake-client.ts";
import { FakeCdpPage } from "../../adapter-cdp/test/fake-cdp-page.ts";
import { FakePlaywrightPage } from "../../adapter-playwright/test/fake-page.ts";
import { spyExecute } from "./helpers.ts";

function sdkPage() {
  return structuredClone(DEFAULT_SDK_PAGE);
}

async function runAdapterJourney(browser: VoiceBrowser): Promise<void> {
  const calls = spyExecute(browser.adapter);

  const clicked = await browser.speak("click Submit");
  expect(clicked.state).toBe("completed");
  expect(clicked.result?.success).toBe(true);

  const typed = await browser.speak("fill Email with bob at example dot com");
  expect(typed.state).toBe("completed");
  expect(typed.intent?.parameters.text).toBe("bob@example.com");

  const selected = await browser.speak("select CN from Country");
  expect(selected.state).toBe("completed");

  const scrolled = await browser.speak("scroll down");
  expect(scrolled.state).toBe("completed");

  const shot = await browser.speak("screenshot");
  expect(shot.state).toBe("completed");

  const pending = await browser.speak("click Delete");
  expect(pending.state).toBe("awaiting_confirmation");
  expect(pending.spoken?.toLowerCase()).toContain("high-risk");
  expect(pending.spoken?.toLowerCase()).not.toContain("two possible matches");
  const executedBeforeConfirm = calls.length;
  await browser.cancel();
  expect(calls.length).toBe(executedBeforeConfirm);

  const ordinal = await browser.speak("click the second Save");
  expect(ordinal.state).toBe("completed");
}

describe("@talonlabs/sdk multi-adapter integration", () => {
  let browser: VoiceBrowser | undefined;

  afterEach(async () => {
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("executes voice commands through an injected Playwright driver", async () => {
    const page = new FakePlaywrightPage({ page: sdkPage() });
    browser = await createVoiceBrowser({
      adapter: "playwright",
      sessionId: "sess_pw_e2e",
      playwright: { page },
    });
    expect(browser.adapter).toBeInstanceOf(PlaywrightBrowserAdapter);
    expect(browser.adapterId).toBe("playwright");
    await runAdapterJourney(browser);
  });

  it("executes voice commands through an injected Agent Browser driver", async () => {
    const client = new FakeAgentBrowserClient({ page: sdkPage() });
    browser = await createVoiceBrowser({
      adapter: "agent-browser",
      sessionId: "sess_ab_e2e",
      agentBrowser: { client },
    });
    expect(browser.adapter).toBeInstanceOf(AgentBrowserAdapter);
    expect(browser.adapterId).toBe("agent-browser");
    await runAdapterJourney(browser);
  });

  it("executes voice commands through an injected CDP Direct driver", async () => {
    const page = new FakeCdpPage({ page: sdkPage() });
    browser = await createVoiceBrowser({
      adapter: "cdp",
      sessionId: "sess_cdp_e2e",
      cdp: { page },
    });
    expect(browser.adapter).toBeInstanceOf(CdpBrowserAdapter);
    expect(browser.adapterId).toBe("cdp-direct");
    await runAdapterJourney(browser);
  });

  it("resolves a unique bare select across multiple dropdowns on real adapters", async () => {
    const page = multiDropdownPage();
    const playwright = await createVoiceBrowser({
      adapter: "playwright",
      sessionId: "sess_pw_select",
      playwright: { page: new FakePlaywrightPage({ page: structuredClone(page) }) },
    });
    const agent = await createVoiceBrowser({
      adapter: "agent-browser",
      sessionId: "sess_ab_select",
      agentBrowser: { client: new FakeAgentBrowserClient({ page: structuredClone(page) }) },
    });
    const cdp = await createVoiceBrowser({
      adapter: "cdp",
      sessionId: "sess_cdp_select",
      cdp: { page: new FakeCdpPage({ page: structuredClone(page) }) },
    });

    try {
      for (const session of [playwright, agent, cdp]) {
        const selected = await session.speak("select Express");
        expect(selected.state).toBe("completed");
        expect(selected.intent?.target?.normalized).toBe("Shipping");
        expect(selected.intent?.parameters.value).toBe("Express");
      }
    } finally {
      await playwright.close();
      await agent.close();
      await cdp.close();
    }
  });
});

function multiDropdownPage() {
  return {
    url: "https://example.test/select",
    title: "Select Fixture",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements: [
      {
        elementId: "el_shipping",
        fingerprint: "fp_shipping",
        role: "combobox",
        accessibleName: "Shipping",
        text: "Standard",
        tagName: "select",
        attributes: { id: "shipping" },
        boundingBox: { x: 24, y: 24, width: 160, height: 32 },
        visible: true,
        enabled: true,
        focused: false,
        value: "Standard",
        options: ["Standard", "Express"],
      },
      {
        elementId: "el_language",
        fingerprint: "fp_language",
        role: "combobox",
        accessibleName: "Language",
        text: "EN",
        tagName: "select",
        attributes: { id: "language" },
        boundingBox: { x: 24, y: 72, width: 160, height: 32 },
        visible: true,
        enabled: true,
        focused: false,
        value: "EN",
        options: ["EN", "ZH"],
      },
    ],
  };
}
