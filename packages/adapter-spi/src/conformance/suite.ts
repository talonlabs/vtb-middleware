import { parseActionResult, parseDOMSnapshot } from "@talonlabs/protocol";
import { describe, expect, it } from "vitest";
import { ADAPTER_ACTIONS } from "../capabilities.js";
import { AdapterError, isAdapterError } from "../errors.js";
import type { BrowserAdapter } from "../types.js";
import { CONFORMANCE_FINGERPRINTS } from "./fixture.js";

export type AdapterFactory = () => BrowserAdapter | Promise<BrowserAdapter>;

const SESSION = {
  sessionId: "sess_conformance",
  intentId: "intent_conformance",
};

function executeOptions(actionId: string, signal?: AbortSignal) {
  return {
    sessionId: SESSION.sessionId,
    intentId: SESSION.intentId,
    actionId,
    signal,
  };
}

async function withConnectedAdapter(
  createAdapter: AdapterFactory,
  run: (adapter: BrowserAdapter) => Promise<void>,
): Promise<void> {
  const adapter = await createAdapter();
  await adapter.connect({ sessionId: SESSION.sessionId, headless: true });
  try {
    await run(adapter);
  } finally {
    await adapter.disconnect();
  }
}

export function runAdapterConformanceSuite(name: string, createAdapter: AdapterFactory): void {
  describe(`BrowserAdapter conformance: ${name}`, () => {
    it("declares a complete capability document", async () => {
      const adapter = await createAdapter();
      const capabilities = adapter.getCapabilities();
      expect(capabilities.adapterId.length).toBeGreaterThan(0);
      expect(capabilities.adapterVersion.length).toBeGreaterThan(0);
      expect(capabilities.snapshotFormat).toBe("vtb.dom.v1");
      expect(capabilities.supportsAbort).toBe(true);
      for (const action of ADAPTER_ACTIONS) {
        expect(capabilities.actions).toContain(action);
      }
    });

    it("rejects snapshot and action calls before connect", async () => {
      const adapter = await createAdapter();
      await expect(
        adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
      ).rejects.toSatisfy((error: unknown) => isAdapterError(error) && error.code === "NOT_CONNECTED");
      await expect(
        adapter.executeAction(
          { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
          executeOptions("act_preconnect"),
        ),
      ).rejects.toSatisfy((error: unknown) => isAdapterError(error) && error.code === "NOT_CONNECTED");
    });

    it("captures a protocol-valid snapshot with unique fingerprints", async () => {
      await withConnectedAdapter(createAdapter, async (adapter) => {
        const snapshot = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
        );
        expect(snapshot.sessionId).toBe(SESSION.sessionId);
        expect(snapshot.elements.length).toBeGreaterThan(0);
        const fingerprints = snapshot.elements.map((element) => element.fingerprint);
        expect(new Set(fingerprints).size).toBe(fingerprints.length);
        const saveButtons = snapshot.elements.filter((element) => element.accessibleName === "Save");
        expect(saveButtons.length).toBeGreaterThanOrEqual(2);
        for (const button of saveButtons) {
          expect(button.duplicateName.ambiguous).toBe(true);
        }
      });
    });

    it("executes click, type, select, scroll, navigate, and screenshot", async () => {
      await withConnectedAdapter(createAdapter, async (adapter) => {
        const click = await adapter.executeAction(
          { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
          executeOptions("act_click"),
        );
        expect(parseActionResult(click).success).toBe(true);

        const typed = await adapter.executeAction(
          { type: "type", fingerprint: CONFORMANCE_FINGERPRINTS.email, text: "user@example.test" },
          executeOptions("act_type"),
        );
        expect(typed.success).toBe(true);

        const selected = await adapter.executeAction(
          { type: "select", fingerprint: CONFORMANCE_FINGERPRINTS.country, value: "CN" },
          executeOptions("act_select"),
        );
        expect(selected.success).toBe(true);

        const scrolled = await adapter.executeAction(
          { type: "scroll", direction: "down", amount: 120 },
          executeOptions("act_scroll"),
        );
        expect(scrolled.success).toBe(true);

        const navigated = await adapter.executeAction(
          { type: "navigate", url: "https://example.test/next" },
          executeOptions("act_navigate"),
        );
        expect(navigated.success).toBe(true);
        expect(navigated.postAction.url).toBe("https://example.test/next");

        const shot = await adapter.executeAction(
          { type: "screenshot", fullPage: true },
          executeOptions("act_screenshot"),
        );
        expect(shot.success).toBe(true);
        expect(shot.screenshot?.mimeType).toBe("image/png");
        expect((shot.screenshot?.base64.length ?? 0) > 0).toBe(true);
      });
    });

    it("returns ELEMENT_NOT_FOUND for an unknown fingerprint", async () => {
      await withConnectedAdapter(createAdapter, async (adapter) => {
        const result = await adapter.executeAction(
          { type: "click", fingerprint: "fp_missing" },
          executeOptions("act_missing"),
        );
        expect(result.success).toBe(false);
        expect(result.errorCode).toBe("ELEMENT_NOT_FOUND");
      });
    });

    it("honors an already-aborted signal for voice barge-in", async () => {
      await withConnectedAdapter(createAdapter, async (adapter) => {
        const controller = new AbortController();
        controller.abort();
        await expect(
          adapter.executeAction(
            { type: "click", fingerprint: CONFORMANCE_FINGERPRINTS.submit },
            executeOptions("act_aborted", controller.signal),
          ),
        ).rejects.toSatisfy((error: unknown) => isAdapterError(error) && error.code === "ABORTED");
      });
    });

    it("fails closed after disconnect", async () => {
      const adapter = await createAdapter();
      await adapter.connect({ sessionId: SESSION.sessionId });
      await adapter.disconnect();
      await expect(
        adapter.captureSnapshot({ sessionId: SESSION.sessionId }),
      ).rejects.toBeInstanceOf(AdapterError);
    });
  });
}
