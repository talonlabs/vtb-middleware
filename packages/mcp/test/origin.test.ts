import { describe, expect, it } from "vitest";
import {
  MockBrowserAdapter,
  type AdapterAction,
  type AdapterActionResult,
  type AdapterCapabilities,
  type BrowserAdapter,
  type ConnectOptions,
  type ExecuteOptions,
  type SnapshotOptions,
} from "@talonlabs/adapter-spi";
import type { DOMSnapshot } from "@talonlabs/protocol";
import { AgentBrowserAdapter } from "@talonlabs/adapter-agent-browser";
import { FakeAgentBrowserClient } from "../../adapter-agent-browser/test/fake-client.ts";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { GuardedBrowserAdapter } from "../src/guarded-adapter.ts";
import { parseCliOptions } from "../src/cli-options.ts";
import { loadCliAdapter } from "../src/adapters.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE } from "./helpers.ts";

class FiveMethodAdapter implements BrowserAdapter {
  readonly inner: MockBrowserAdapter;
  lastConnect: ConnectOptions | null = null;

  constructor(inner = new MockBrowserAdapter({ page: MCP_TEST_PAGE })) {
    this.inner = inner;
  }

  async connect(options: ConnectOptions): Promise<void> {
    this.lastConnect = options;
    await this.inner.connect(options);
  }

  disconnect(): Promise<void> {
    return this.inner.disconnect();
  }

  getCapabilities(): AdapterCapabilities {
    return this.inner.getCapabilities();
  }

  captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
    return this.inner.captureSnapshot(options);
  }

  executeAction(action: AdapterAction, options: ExecuteOptions): Promise<AdapterActionResult> {
    return this.inner.executeAction(action, options);
  }
}

describe("MCP origin enforcement and adapter parity", () => {
  it("keeps five-method custom adapters working and propagates headless", async () => {
    const adapter = new FiveMethodAdapter();
    const guarded = new GuardedBrowserAdapter(adapter, [ALLOWED_ORIGIN], true);
    await guarded.connect({ sessionId: "sess_five" });
    expect(adapter.lastConnect?.headless).toBe(true);
    const snapshot = await guarded.captureSnapshot({ sessionId: "sess_five" });
    expect(snapshot.url).toBe("https://example.test/app");
    await guarded.disconnect();
  });

  it("propagates headed mode as headless false", async () => {
    const adapter = new FiveMethodAdapter();
    const guarded = new GuardedBrowserAdapter(adapter, [ALLOWED_ORIGIN], false);
    await guarded.connect({ sessionId: "sess_headed" });
    expect(adapter.lastConnect?.headless).toBe(false);
    await guarded.disconnect();
  });

  it("quarantines after a blocked cross-origin redirect even if the next snapshot cannot read the document", async () => {
    class BlockedRedirectAdapter extends FiveMethodAdapter {
      override async executeAction(
        action: AdapterAction,
        options: ExecuteOptions,
      ): Promise<AdapterActionResult> {
        const result = await this.inner.executeAction(action, options);
        if (action.type === "navigate" && action.url.endsWith("/redirect")) {
          return {
            ...result,
            success: false,
            errorCode: "NAVIGATION_FAILED",
            errorMessage: "Navigation failed: net::ERR_BLOCKED_BY_CLIENT",
          };
        }
        return result;
      }

      override async captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
        if (this.inner) {
          throw new TypeError("Cannot read properties of null (reading 'lang')");
        }
        return super.captureSnapshot(options);
      }
    }

    const adapter = new BlockedRedirectAdapter();
    const guarded = new GuardedBrowserAdapter(adapter, [ALLOWED_ORIGIN], true);
    await guarded.connect({ sessionId: "sess_redirect" });
    const blocked = await guarded.executeAction(
      { type: "navigate", url: "https://example.test/redirect" },
      { sessionId: "sess_redirect", intentId: "intent_redirect", actionId: "act_redirect" },
    );
    expect(blocked.success).toBe(false);
    await expect(guarded.captureSnapshot({ sessionId: "sess_redirect" })).rejects.toThrow(
      /quarantined because the page left the origin allowlist/,
    );
    await guarded.disconnect();
  });

  it("quarantines a session that lands on a disallowed page and returns no content", async () => {
    const adapter = new MockBrowserAdapter({ page: MCP_TEST_PAGE });
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
    });
    await session.observe({});
    const mutated = structuredClone(MCP_TEST_PAGE);
    mutated.url = "https://evil.test/secret";
    mutated.title = "Stolen";
    mutated.elements[0]!.accessibleName = "Secret Token";
    adapter.replacePage(mutated);

    const observed = await session.observe({});
    expect("status" in observed).toBe(true);
    if ("status" in observed) {
      expect(observed.status).toBe("rejected");
      expect(JSON.stringify(observed)).not.toContain("Stolen");
      expect(JSON.stringify(observed)).not.toContain("Secret Token");
      expect(JSON.stringify(observed)).not.toContain("evil.test");
    }

    const again = await session.observe({});
    expect("status" in again).toBe(true);
    if ("status" in again) {
      expect(again.status).toBe("rejected");
      expect(JSON.stringify(again)).not.toContain("Stolen");
    }
    await session.close();
  });

  it("quarantines agent-browser sessions through post-action origin checks", async () => {
    const client = new FakeAgentBrowserClient({
      page: {
        ...MCP_TEST_PAGE,
        url: "https://example.test/app",
      },
    });
    const adapter = new AgentBrowserAdapter({ client });
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
    });
    const observed = await session.observe({});
    expect("snapshotId" in observed).toBe(true);

    client.forceUrl("https://evil.test/phish");
    const clicked = await session.act({
      requestId: "ab-click",
      action: { type: "click", target: { name: "Continue" } },
    });
    expect(["rejected", "error"]).toContain(clicked.status);
    expect(JSON.stringify(clicked)).not.toContain("evil.test/phish");
    expect(JSON.stringify(clicked)).not.toContain("phish");

    const blocked = await session.observe({});
    expect("status" in blocked).toBe(true);
    if ("status" in blocked) {
      expect(JSON.stringify(blocked)).not.toContain("phish");
    }
    await session.close();
  });

  it("parses CLI adapter, headed, mode, and approval flags", () => {
    const options = parseCliOptions([
      "--allow-origin",
      "https://example.test",
      "--adapter",
      "playwright",
      "--mode",
      "confirm-all",
      "--headed",
      "--approval",
      "none",
    ]);
    expect(options).toEqual({
      allowedOrigins: ["https://example.test"],
      adapter: "playwright",
      mode: "confirm-all",
      headed: true,
      approval: "none",
      demo: false,
      doctor: false,
    });
  });

  it("keeps demo approval unavailable by default and honors explicit local approval", () => {
    expect(parseCliOptions(["--demo"]).approval).toBe("none");
    expect(parseCliOptions(["--demo", "--approval", "local"]).approval).toBe("local");
    expect(parseCliOptions(["--demo", "--approval", "none"]).approval).toBe("none");
  });

  it("loads the selected CLI adapter implementation", async () => {
    const cdp = await loadCliAdapter("cdp");
    const playwright = await loadCliAdapter("playwright");
    const agent = await loadCliAdapter("agent-browser");
    expect(cdp.getCapabilities().adapterId).toBe("cdp-direct");
    expect(playwright.getCapabilities().adapterId).toBe("playwright");
    expect(agent.getCapabilities().adapterId).toBe("agent-browser");
  });
});
