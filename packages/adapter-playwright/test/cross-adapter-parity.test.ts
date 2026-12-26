import {
  CONFORMANCE_FINGERPRINTS,
  isAdapterError,
  type AdapterAction,
  type AdapterActionResult,
  type BrowserAdapter,
} from "@talonlabs/adapter-spi";
import { parseActionResult, parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { AgentBrowserAdapter } from "../../adapter-agent-browser/src/index.ts";
import { createConformanceAgentBrowserClient } from "../../adapter-agent-browser/test/fake-client.ts";
import { PlaywrightBrowserAdapter } from "../src/index.ts";
import { createConformancePlaywrightPage } from "./fake-page.ts";

const SESSION = {
  sessionId: "sess_parity",
  intentId: "intent_parity",
};

function executeOptions(actionId: string, signal?: AbortSignal) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
    signal,
  };
}

function createAdapters(): Array<{ name: string; adapter: BrowserAdapter }> {
  return [
    {
      name: "playwright",
      adapter: new PlaywrightBrowserAdapter({ page: createConformancePlaywrightPage() }),
    },
    {
      name: "agent-browser",
      adapter: new AgentBrowserAdapter({ client: createConformanceAgentBrowserClient() }),
    },
  ];
}

function protocolShape(result: AdapterActionResult) {
  const { screenshot: _screenshot, ...protocolResult } = result;
  return parseActionResult(protocolResult);
}

const CORE_ACTIONS: AdapterAction[] = [
  { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
  { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "user@example.test" },
  { type: "select", fingerprint: CONFORMANCE_FINGERPRINTS.country, value: "CN" },
  { type: "scroll", direction: "down", amount: 120 },
  { type: "navigate", url: "https://example.test/next" },
  { type: "screenshot", fullPage: true },
];

describe("cross-adapter parity", () => {
  it("captures protocol-valid snapshots with the same conformance fingerprints", async () => {
    const fingerprintsByAdapter: string[][] = [];
    for (const { adapter } of createAdapters()) {
      await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
      const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: SESSION.sessionId }));
      fingerprintsByAdapter.push(snapshot.elements.map((element) => element.fingerprint).sort());
      const saveButtons = snapshot.elements.filter((element) => element.accessibleName === "Save");
      expect(saveButtons.length).toBeGreaterThanOrEqual(2);
      expect(saveButtons.every((element) => element.duplicateName.ambiguous)).toBe(true);
      await adapter.disconnect();
    }
    expect(fingerprintsByAdapter[0]).toEqual(fingerprintsByAdapter[1]);
  });

  it("returns consistent ActionResult shapes for core actions", async () => {
    const resultsByAdapter: AdapterActionResult[][] = [];
    for (const { adapter } of createAdapters()) {
      await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
      const results: AdapterActionResult[] = [];
      for (const [index, action] of CORE_ACTIONS.entries()) {
        results.push(await adapter.executeAction(action, executeOptions(`act_parity_${index}`)));
      }
      resultsByAdapter.push(results);
      await adapter.disconnect();
    }

    const [playwrightResults, agentResults] = resultsByAdapter;
    expect(playwrightResults).toBeDefined();
    expect(agentResults).toBeDefined();
    for (let index = 0; index < CORE_ACTIONS.length; index += 1) {
      const left = protocolShape(playwrightResults![index]!);
      const right = protocolShape(agentResults![index]!);
      expect(left.success).toBe(true);
      expect(right.success).toBe(true);
      expect(left.errorCode).toBe(right.errorCode);
      expect(left.aborted).toBe(right.aborted);
      expect(Object.keys(left).sort()).toEqual(Object.keys(right).sort());
    }

    expect(playwrightResults![4]?.postAction.url).toBe("https://example.test/next");
    expect(agentResults![4]?.postAction.url).toBe("https://example.test/next");
    expect(playwrightResults![5]?.screenshot?.mimeType).toBe("image/png");
    expect(agentResults![5]?.screenshot?.mimeType).toBe("image/png");
  });

  it("returns ELEMENT_NOT_FOUND for an unknown fingerprint on both adapters", async () => {
    for (const { adapter } of createAdapters()) {
      await adapter.connect({ sessionId: SESSION.sessionId });
      const result = await adapter.executeAction(
        { type: "click", fingerprint: "fp_missing" },
        executeOptions("act_missing"),
      );
      const parsed = protocolShape(result);
      expect(parsed.success).toBe(false);
      expect(parsed.errorCode).toBe("ELEMENT_NOT_FOUND");
      await adapter.disconnect();
    }
  });

  it("throws ABORTED for an already-aborted barge-in signal on both adapters", async () => {
    for (const { adapter } of createAdapters()) {
      await adapter.connect({ sessionId: SESSION.sessionId });
      const controller = new AbortController();
      controller.abort();
      await expect(
        adapter.executeAction(
          { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
          executeOptions("act_aborted", controller.signal),
        ),
      ).rejects.toSatisfy((error: unknown) => isAdapterError(error) && error.code === "ABORTED");
      await adapter.disconnect();
    }
  });
});
