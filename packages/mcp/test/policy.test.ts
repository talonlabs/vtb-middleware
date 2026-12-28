import { describe, expect, it, vi } from "vitest";
import { MockBrowserAdapter, type MockPage } from "@talonlabs/adapter-spi";
import { applyConfidenceGate, applyFinalDecisionPolicy } from "@talonlabs/core";
import { matchIntent } from "@talonlabs/matcher";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { buildStructuredIntent } from "../src/intent.ts";
import { agentActionRequiresConfirmation, createAgentDecisionPolicy } from "../src/policy.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE, RecordingApprovalProvider } from "./helpers.ts";

const ZH_DELETE = "\u5220\u9664";
const ZH_PAY = "\u4ed8\u6b3e";
const ZH_SUBMIT = "\u63d0\u4ea4";
const ZH_PAYMENT = "\u652f\u4ed8";

function clonePage(overrides: Partial<MockPage> = {}): MockPage {
  return {
    ...structuredClone(MCP_TEST_PAGE),
    ...overrides,
    elements: overrides.elements ?? structuredClone(MCP_TEST_PAGE.elements),
  };
}

function button(id: string, name: string, extra: Record<string, string> = {}) {
  return {
    elementId: `el_${id}`,
    fingerprint: `fp_${id}`,
    role: "button",
    accessibleName: name,
    text: name,
    tagName: "button",
    attributes: { id, ...extra },
    boundingBox: { x: 24, y: 260, width: 120, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
  };
}

async function decide(
  page: MockPage,
  action: Parameters<typeof buildStructuredIntent>[0]["action"],
  mode: "guarded" | "confirm-all" | "read-only" = "guarded",
) {
  const adapter = new MockBrowserAdapter({ page });
  await adapter.connect({ sessionId: "sess_policy" });
  const snapshot = await adapter.captureSnapshot({ sessionId: "sess_policy" });
  const built = buildStructuredIntent({
    sessionId: "sess_policy",
    requestId: "req_policy",
    action,
  });
  const raw = matchIntent(built.intent, snapshot);
  let envelope = applyConfidenceGate(built.intent, raw, snapshot.snapshotId, snapshot);
  envelope = applyFinalDecisionPolicy(createAgentDecisionPolicy(mode), {
    intent: built.intent,
    snapshot,
    envelope,
  });
  await adapter.disconnect();
  return { envelope, snapshot, intent: built.intent };
}

function createSession(options: {
  page?: MockPage;
  approval?: RecordingApprovalProvider | ImmediateDeclineApprovalProvider;
  mode?: "guarded" | "confirm-all" | "read-only";
} = {}) {
  const adapter = new MockBrowserAdapter({ page: options.page ?? MCP_TEST_PAGE });
  const session = new VtbMcpSession({
    adapter,
    allowedOrigins: [ALLOWED_ORIGIN],
    mode: options.mode,
    approval: options.approval ?? new ImmediateDeclineApprovalProvider(),
  });
  return { adapter, session };
}

describe("MCP agent policy", () => {
  it("requires confirmation for English delete, payment, and submit actions", async () => {
    for (const name of ["Delete", "Payment", "Pay now", "Submit"]) {
      const page = clonePage({
        elements: [
          ...structuredClone(MCP_TEST_PAGE.elements).filter((element) => element.accessibleName !== name),
          button(`en_${name.toLowerCase().replace(/\s+/g, "_")}`, name),
        ],
      });
      const { envelope } = await decide(page, { type: "click", target: { name } });
      expect(envelope.decision, name).toBe("confirm");
    }
  });

  it("requires confirmation for Chinese delete, payment, and submit actions", async () => {
    for (const name of [ZH_DELETE, ZH_PAY, ZH_PAYMENT, ZH_SUBMIT]) {
      const page = clonePage({
        elements: [...structuredClone(MCP_TEST_PAGE.elements), button(`zh_${name}`, name)],
      });
      const { envelope } = await decide(page, { type: "click", target: { name } });
      expect(envelope.decision, name).toBe("confirm");
    }
  });

  it("requires confirmation when a benign query resolves to a destructive element", async () => {
    const page = clonePage({
      elements: [
        ...structuredClone(MCP_TEST_PAGE.elements).filter((element) => element.accessibleName !== "Continue"),
        {
          ...button("continue", "Continue"),
          text: "Delete account",
          attributes: { id: "continue", title: "Delete account" },
        },
      ],
    });
    const { envelope, snapshot, intent } = await decide(page, {
      type: "click",
      target: { name: "Continue" },
    });
    expect(agentActionRequiresConfirmation(intent, snapshot, envelope)).toBe(true);
    expect(envelope.decision).toBe("confirm");
  });

  it("requires confirmation for high-risk actions inside a foreground dialog", async () => {
    const page = clonePage({
      elements: [
        ...structuredClone(MCP_TEST_PAGE.elements),
        button("dialog_delete", "Delete", { "data-vtb-layer": "foreground" }),
      ],
    });
    const { envelope } = await decide(page, { type: "click", target: { name: "Delete" } });
    expect(envelope.decision).toBe("confirm");
  });

  it("rejects duplicate targets with zero mutations", async () => {
    const page = clonePage({
      elements: [
        ...structuredClone(MCP_TEST_PAGE.elements),
        button("save_a", "Save"),
        button("save_b", "Save"),
      ],
    });
    const approval = new RecordingApprovalProvider();
    const { adapter, session } = createSession({ page, approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const result = await session.act({
      requestId: "dup-1",
      action: { type: "click", target: { name: "Save" } },
    });
    expect(result.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    expect(approval.requests).toHaveLength(0);
    await session.close();
  });

  it("rejects low-confidence targets with zero mutations", async () => {
    const { adapter, session } = createSession();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const result = await session.act({
      requestId: "low-1",
      action: { type: "click", target: { name: "NoSuchControlXYZ" } },
    });
    expect(result.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("blocks typing into sensitive fields with zero mutations", async () => {
    const page = clonePage({
      elements: [
        ...structuredClone(MCP_TEST_PAGE.elements),
        {
          elementId: "el_password",
          fingerprint: "fp_password",
          role: "textbox",
          accessibleName: "Password",
          text: "",
          tagName: "input",
          attributes: { id: "password", type: "password", autocomplete: "current-password" },
          boundingBox: { x: 24, y: 300, width: 240, height: 32 },
          visible: true,
          enabled: true,
          focused: false,
          value: "",
        },
      ],
    });
    const { adapter, session } = createSession({ page });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const result = await session.act({
      requestId: "secret-1",
      action: { type: "type", target: { name: "Password" }, text: "hunter2" },
    });
    expect(result.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("enforces read-only mode for click, type, and select", async () => {
    const { adapter, session } = createSession({ mode: "read-only" });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const clicked = await session.act({
      requestId: "ro-click",
      action: { type: "click", target: { name: "Continue" } },
    });
    const typed = await session.act({
      requestId: "ro-type",
      action: { type: "type", target: { name: "Email" }, text: "a@example.test" },
    });
    expect(clicked.status).toBe("rejected");
    expect(typed.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("requires approval for ordinary actions in confirm-all mode", async () => {
    const approval = new RecordingApprovalProvider();
    approval.next = "declined";
    const { adapter, session } = createSession({ approval, mode: "confirm-all" });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const result = await session.act({
      requestId: "all-1",
      action: { type: "click", target: { name: "Continue" } },
    });
    expect(approval.requests).toHaveLength(1);
    expect(result.status).toBe("canceled");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });
});
