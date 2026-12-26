import {
  CONFORMANCE_FINGERPRINTS,
  type AdapterAction,
  type AdapterActionResult,
  type BrowserAdapter,
} from "@talonlabs/adapter-spi";
import { parseActionResult, parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { AgentBrowserAdapter } from "../../adapter-agent-browser/src/index.ts";
import { createConformanceAgentBrowserClient } from "../../adapter-agent-browser/test/fake-client.ts";
import { PlaywrightBrowserAdapter } from "../../adapter-playwright/src/index.ts";
import { createConformancePlaywrightPage } from "../../adapter-playwright/test/fake-page.ts";
import { CdpBrowserAdapter } from "../src/index.ts";
import { createConformanceCdpPage } from "./fake-cdp-page.ts";

const SESSION = {
  sessionId: "sess_cdp_parity",
  intentId: "intent_cdp_parity",
};

function executeOptions(actionId: string) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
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
    {
      name: "cdp-direct",
      adapter: new CdpBrowserAdapter({ page: createConformanceCdpPage() }),
    },
  ];
}

const CORE_ACTIONS: AdapterAction[] = [
  { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
  { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "user@example.test" },
  { type: "select", fingerprint: CONFORMANCE_FINGERPRINTS.country, value: "CN" },
  { type: "scroll", direction: "down", amount: 120 },
  { type: "navigate", url: "https://example.test/next" },
  { type: "screenshot", fullPage: true },
];

function protocolShape(result: AdapterActionResult) {
  const { screenshot: _screenshot, ...protocolResult } = result;
  return parseActionResult(protocolResult);
}

describe("CDP Direct cross-adapter parity", () => {
  it("captures protocol-valid snapshots with the same conformance fingerprints", async () => {
    const fingerprintsByAdapter: string[][] = [];
    for (const { adapter } of createAdapters()) {
      await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
      const snapshot = parseDOMSnapshot(
        await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
      );
      fingerprintsByAdapter.push(snapshot.elements.map((element) => element.fingerprint).sort());
      const saveButtons = snapshot.elements.filter((element) => element.accessibleName === "Save");
      expect(saveButtons.length).toBeGreaterThanOrEqual(2);
      expect(saveButtons.every((element) => element.duplicateName.ambiguous)).toBe(true);
      await adapter.disconnect();
    }
    expect(fingerprintsByAdapter[0]).toEqual(fingerprintsByAdapter[1]);
    expect(fingerprintsByAdapter[0]).toEqual(fingerprintsByAdapter[2]);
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

    for (const results of resultsByAdapter) {
      expect(results).toHaveLength(CORE_ACTIONS.length);
      for (const result of results) {
        expect(protocolShape(result).success).toBe(true);
      }
    }
    const baseline = resultsByAdapter[0]!;
    for (const results of resultsByAdapter.slice(1)) {
      for (let index = 0; index < CORE_ACTIONS.length; index += 1) {
        const left = protocolShape(baseline[index]!);
        const right = protocolShape(results[index]!);
        expect(right.errorCode).toBe(left.errorCode);
        expect(right.aborted).toBe(left.aborted);
        expect(Object.keys(right).sort()).toEqual(Object.keys(left).sort());
      }
      expect(results[4]?.postAction.url).toBe("https://example.test/next");
    }
  });
});
