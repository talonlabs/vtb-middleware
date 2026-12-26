import { describe, expect, it } from "vitest";
import { AdapterError, MockBrowserAdapter } from "../src/index.ts";

describe("MockBrowserAdapter", () => {
  it("types into the email field and reflects the value on the next snapshot", async () => {
    const adapter = new MockBrowserAdapter();
    await adapter.connect({ sessionId: "sess_mock" });
    await adapter.executeAction(
      { type: "type", fingerprint: "fp_email", text: "hello" },
      { sessionId: "sess_mock", intentId: "intent_mock", actionId: "act_type" },
    );
    const snapshot = await adapter.captureSnapshot({ sessionId: "sess_mock" });
    const email = snapshot.elements.find((element) => element.fingerprint === "fp_email");
    expect(email?.text).toBe("hello");
    await adapter.disconnect();
  });

  it("aborts an in-flight delayed action", async () => {
    const adapter = new MockBrowserAdapter({ executeDelayMs: 50 });
    await adapter.connect({ sessionId: "sess_mock" });
    const controller = new AbortController();
    const pending = adapter.executeAction(
      { type: "click", fingerprint: "fp_submit" },
      {
        sessionId: "sess_mock",
        intentId: "intent_mock",
        actionId: "act_delay",
        signal: controller.signal,
      },
    );
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(AdapterError);
    await adapter.disconnect();
  });
});
