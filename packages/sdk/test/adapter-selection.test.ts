import { describe, expect, it } from "vitest";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import { createVoiceBrowser } from "../src/index.ts";
import { createCustomMockAdapter } from "./helpers.ts";

describe("@talonlabs/sdk adapter selection", () => {
  it("defaults to the mock adapter and connects without optional browser packages", async () => {
    const browser = await createVoiceBrowser({ sessionId: "sess_default_mock" });
    try {
      expect(browser.adapterId).toBe("mock");
      expect(browser.adapter).toBeInstanceOf(MockBrowserAdapter);
      const outcome = await browser.speak("click Submit");
      expect(outcome.state).toBe("completed");
    } finally {
      await browser.close();
    }
  });

  it("selects the mock preset explicitly", async () => {
    const browser = await createVoiceBrowser({ adapter: "mock", sessionId: "sess_mock_preset" });
    try {
      expect(browser.adapterId).toBe("mock");
    } finally {
      await browser.close();
    }
  });

  it("accepts a custom BrowserAdapter instance", async () => {
    const custom = createCustomMockAdapter();
    const browser = await createVoiceBrowser({
      adapter: custom,
      sessionId: "sess_custom",
    });
    try {
      expect(browser.adapter).toBe(custom);
      expect(browser.adapterId).toBe("mock");
      const outcome = await browser.speak("click Submit");
      expect(outcome.state).toBe("completed");
    } finally {
      await browser.close();
    }
  });

  it("loads the playwright preset without connecting when autoConnect is false", async () => {
    const browser = await createVoiceBrowser({
      adapter: "playwright",
      autoConnect: false,
      sessionId: "sess_pw",
    });
    try {
      expect(browser.adapterId).toBe("playwright");
    } finally {
      await browser.close();
    }
  });

  it("loads the agent-browser preset without connecting when autoConnect is false", async () => {
    const browser = await createVoiceBrowser({
      adapter: "agent-browser",
      autoConnect: false,
      sessionId: "sess_ab",
    });
    try {
      expect(browser.adapterId).toBe("agent-browser");
    } finally {
      await browser.close();
    }
  });

  it("loads the cdp preset without connecting when autoConnect is false", async () => {
    const browser = await createVoiceBrowser({
      adapter: "cdp",
      autoConnect: false,
      sessionId: "sess_cdp",
    });
    try {
      expect(browser.adapterId).toBe("cdp-direct");
    } finally {
      await browser.close();
    }
  });
});
