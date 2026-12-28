import { describe, expect, it } from "vitest";
import { AdapterError, createOriginNavigationGuard, isAdapterError } from "@talonlabs/adapter-spi";
import { PlaywrightBrowserAdapter } from "../src/index.ts";
import { FakePlaywrightPage } from "./fake-page.ts";
import { MCP_LIKE_PAGE } from "./navigation-fixture.ts";

describe("Playwright navigation guard", () => {
  it("blocks disallowed schemes, credentials, and unlisted origins", async () => {
    const page = new FakePlaywrightPage({ page: MCP_LIKE_PAGE });
    const adapter = new PlaywrightBrowserAdapter({ page });
    await adapter.setNavigationGuard(createOriginNavigationGuard(["https://example.test"]));
    await adapter.connect({ sessionId: "sess_pw_nav", headless: true });

    for (const url of [
      "file:///tmp/secret",
      "javascript:alert(1)",
      "data:text/html,hi",
      "chrome://settings",
      "https://user:pass@example.test/",
      "https://evil.test/",
    ]) {
      await expect(
        adapter.executeAction(
          { type: "navigate", url },
          { sessionId: "sess_pw_nav", intentId: "intent_nav", actionId: `act_${url}` },
        ),
      ).resolves.toMatchObject({ success: false });
    }

    const allowed = await adapter.executeAction(
      { type: "navigate", url: "https://example.test/next" },
      { sessionId: "sess_pw_nav", intentId: "intent_nav", actionId: "act_ok" },
    );
    expect(allowed.success).toBe(true);
    expect(page.url()).toBe("https://example.test/next");
    await adapter.disconnect();
  });

  it("still navigates allowed origins when no guard is installed", async () => {
    const adapter = new PlaywrightBrowserAdapter({
      page: new FakePlaywrightPage({ page: MCP_LIKE_PAGE }),
    });
    await adapter.connect({ sessionId: "sess_pw_plain", headless: true });
    const result = await adapter.executeAction(
      { type: "navigate", url: "https://example.test/plain" },
      { sessionId: "sess_pw_plain", intentId: "intent_nav", actionId: "act_plain" },
    );
    expect(result.success).toBe(true);
    await adapter.disconnect();
  });

  it("treats blocked navigation as NAVIGATION_FAILED", async () => {
    const adapter = new PlaywrightBrowserAdapter({
      page: new FakePlaywrightPage({ page: MCP_LIKE_PAGE }),
    });
    await adapter.setNavigationGuard(createOriginNavigationGuard(["https://example.test"]));
    await adapter.connect({ sessionId: "sess_pw_fail", headless: true });
    const result = await adapter.executeAction(
      { type: "navigate", url: "https://evil.test/" },
      { sessionId: "sess_pw_fail", intentId: "intent_nav", actionId: "act_evil" },
    );
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("NAVIGATION_FAILED");
    expect(isAdapterError(new AdapterError("NAVIGATION_FAILED", "x"))).toBe(true);
    await adapter.disconnect();
  });
});
