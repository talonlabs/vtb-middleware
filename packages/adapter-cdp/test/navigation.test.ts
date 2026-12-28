import { describe, expect, it } from "vitest";
import { createOriginNavigationGuard } from "@talonlabs/adapter-spi";
import { CdpBrowserAdapter } from "../src/index.ts";
import { FakeCdpPage } from "./fake-cdp-page.ts";

const PAGE = {
  url: "https://example.test/app",
  title: "MCP Fixture",
  viewport: { width: 1280, height: 720 },
  scrollX: 0,
  scrollY: 0,
  elements: [
    {
      elementId: "el_continue",
      fingerprint: "fp_continue",
      role: "button",
      accessibleName: "Continue",
      text: "Continue",
      tagName: "button",
      attributes: { id: "continue" },
      boundingBox: { x: 24, y: 24, width: 96, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
  ],
};

describe("CDP navigation guard", () => {
  it("blocks disallowed schemes, credentials, and unlisted origins", async () => {
    const page = new FakeCdpPage({ page: PAGE });
    const adapter = new CdpBrowserAdapter({ page });
    await adapter.setNavigationGuard(createOriginNavigationGuard(["https://example.test"]));
    await adapter.connect({ sessionId: "sess_cdp_nav", headless: true });

    for (const url of [
      "file:///tmp/secret",
      "javascript:alert(1)",
      "data:text/html,hi",
      "chrome://settings",
      "https://user:pass@example.test/",
      "https://evil.test/",
    ]) {
      const blocked = await adapter.executeAction(
        { type: "navigate", url },
        { sessionId: "sess_cdp_nav", intentId: "intent_nav", actionId: `act_${url}` },
      );
      expect(blocked.success, url).toBe(false);
    }

    const allowed = await adapter.executeAction(
      { type: "navigate", url: "https://example.test/next" },
      { sessionId: "sess_cdp_nav", intentId: "intent_nav", actionId: "act_ok" },
    );
    expect(allowed.success).toBe(true);
    expect(allowed.postAction.url).toBe("https://example.test/next");
    await adapter.disconnect();
  });
});
