import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MockBrowserAdapter, type MockPage } from "@talonlabs/adapter-spi";
import { applyConfidenceGate, applyFinalDecisionPolicy } from "@talonlabs/core";
import { matchIntent } from "@talonlabs/matcher";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { parseCliOptions } from "../src/cli-options.ts";
import { buildStructuredIntent } from "../src/intent.ts";
import { createAgentDecisionPolicy, type AgentMode } from "../src/policy.ts";
import { applySafetyPreset, isMutatingNavigation, parseSafetyPreset, type SafetyPreset } from "../src/presets.ts";
import { SCHEMA_VERSION, type ConfidenceEnvelope } from "@talonlabs/protocol";
import { createVtbMcpServer } from "../src/server.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE, RecordingApprovalProvider } from "./helpers.ts";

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
    role: extra.role ?? "button",
    accessibleName: name,
    text: name,
    tagName: extra.tagName ?? "button",
    attributes: { id, ...extra },
    boundingBox: { x: 24, y: 260, width: 120, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
  };
}

function link(id: string, name: string, href = "/docs") {
  return {
    elementId: `el_${id}`,
    fingerprint: `fp_${id}`,
    role: "link",
    accessibleName: name,
    text: name,
    tagName: "a",
    attributes: { id, href },
    boundingBox: { x: 24, y: 260, width: 120, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
  };
}

function emailField() {
  return {
    elementId: "el_email",
    fingerprint: "fp_email",
    role: "textbox",
    accessibleName: "Email",
    text: "",
    tagName: "input",
    attributes: { id: "email", type: "email", "aria-label": "Email" },
    boundingBox: { x: 24, y: 72, width: 240, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    value: "",
  };
}

async function decide(
  page: MockPage,
  action: Parameters<typeof buildStructuredIntent>[0]["action"],
  options: { mode?: AgentMode; preset?: SafetyPreset } = {},
) {
  const adapter = new MockBrowserAdapter({ page });
  await adapter.connect({ sessionId: "sess_preset" });
  const snapshot = await adapter.captureSnapshot({ sessionId: "sess_preset" });
  const built = buildStructuredIntent({
    sessionId: "sess_preset",
    requestId: "req_preset",
    action,
  });
  const raw = matchIntent(built.intent, snapshot);
  let envelope = applyConfidenceGate(built.intent, raw, snapshot.snapshotId, snapshot);
  envelope = applyFinalDecisionPolicy(createAgentDecisionPolicy(options.mode ?? "guarded", options.preset), {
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
  mode?: AgentMode;
  preset?: SafetyPreset;
  traceFile?: string;
} = {}) {
  const adapter = new MockBrowserAdapter({ page: options.page ?? MCP_TEST_PAGE });
  const session = new VtbMcpSession({
    adapter,
    allowedOrigins: [ALLOWED_ORIGIN],
    mode: options.mode,
    preset: options.preset,
    approval: options.approval ?? new ImmediateDeclineApprovalProvider(),
    traceFile: options.traceFile,
  });
  return { adapter, session };
}

describe("safety preset parsing", () => {
  it("parses each built-in --preset name", () => {
    for (const preset of ["readonly-prod", "confirm-destructive", "strict-qa"] as const) {
      const args = ["--allow-origin", "https://example.test", "--preset", preset];
      if (preset === "strict-qa") {
        args.push("--trace-file", "/tmp/vtb-strict-qa.jsonl");
      }
      expect(parseCliOptions(args).preset).toBe(preset);
    }
  });

  it("rejects unknown preset names with a clear error", () => {
    expect(() =>
      parseCliOptions(["--allow-origin", "https://example.test", "--preset", "yolo"]),
    ).toThrow(/Unknown preset: yolo/);
    expect(() => parseSafetyPreset("prod")).toThrow(/Unknown preset: prod/);
  });

  it("requires a value for --preset", () => {
    expect(() => parseCliOptions(["--allow-origin", "https://example.test", "--preset"])).toThrow(
      /--preset requires a value/,
    );
  });

  it("requires --trace-file when --preset strict-qa is set", () => {
    expect(() =>
      parseCliOptions(["--allow-origin", "https://example.test", "--preset", "strict-qa"]),
    ).toThrow(/strict-qa requires --trace-file/);
  });

  it("keeps --mode and --approval alongside --preset", () => {
    const options = parseCliOptions([
      "--allow-origin",
      "https://example.test",
      "--mode",
      "confirm-all",
      "--approval",
      "none",
      "--preset",
      "confirm-destructive",
    ]);
    expect(options.mode).toBe("confirm-all");
    expect(options.approval).toBe("none");
    expect(options.preset).toBe("confirm-destructive");
  });
});

describe("readonly-prod preset", () => {
  it("allows observe-style read actions: search typing, link clicks, scroll, and allowlisted navigation", async () => {
    const page = clonePage({
      elements: [...structuredClone(MCP_TEST_PAGE.elements), link("docs", "Docs")],
    });
    expect((await decide(page, { type: "type", target: { name: "Search" }, text: "orders" }, { preset: "readonly-prod" })).envelope.decision).toBe("execute");
    expect((await decide(page, { type: "click", target: { name: "Docs" } }, { preset: "readonly-prod" })).envelope.decision).toBe("execute");
    expect((await decide(page, { type: "scroll", direction: "down" }, { preset: "readonly-prod" })).envelope.decision).toBe("execute");
    expect(
      (await decide(page, { type: "navigate", url: "https://example.test/docs" }, { preset: "readonly-prod" })).envelope.decision,
    ).toBe("execute");
  });

  it("blocks form fills, mutating clicks, and non-read navigation", async () => {
    const page = clonePage();
    expect((await decide(page, { type: "type", target: { name: "Email" }, text: "a@example.test" }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "select", target: { name: "Country" }, value: "CN" }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "Continue" } }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "Delete" } }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect(
      (await decide(page, { type: "navigate", url: "https://example.test/checkout" }, { preset: "readonly-prod" })).envelope.decision,
    ).toBe("reject");
  });

  it("fails closed on ambiguous click targets", async () => {
    const page = clonePage({
      elements: [...structuredClone(MCP_TEST_PAGE.elements), button("save_a", "Save"), button("save_b", "Save")],
    });
    const { envelope } = await decide(page, { type: "click", target: { name: "Save" } }, { preset: "readonly-prod" });
    expect(envelope.decision).toBe("reject");
  });

  it("does not treat caller-supplied search words as a search control on a form field", async () => {
    const page = clonePage({
      elements: [emailField()],
    });
    const { envelope } = await decide(
      page,
      { type: "type", target: { name: "find Email" }, text: "a@example.test" },
      { preset: "readonly-prod" },
    );
    expect(envelope.decision).toBe("reject");

    const { adapter, session } = createSession({ page, preset: "readonly-prod" });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const typed = await session.act({
      requestId: "ro-prod-find-email",
      action: { type: "type", target: { name: "find Email" }, text: "a@example.test" },
    });
    expect(typed.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("rejects submit buttons, toggle controls, and destructive links or tabs", async () => {
    const page = clonePage({
      elements: [
        button("next_submit", "Next", { type: "submit" }),
        button("toggle_2fa", "Toggle 2FA"),
        link("delete_account", "Delete Account", "/account/delete"),
        button("delete_workspace", "Delete Workspace", { role: "tab" }),
      ],
    });
    expect((await decide(page, { type: "click", target: { name: "Next" } }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "Toggle 2FA" } }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "Delete Account" } }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "Delete Workspace" } }, { preset: "readonly-prod" })).envelope.decision).toBe("reject");
  });

  it("rejects low-confidence search typing and non-http navigation schemes", async () => {
    const page = clonePage();
    const adapter = new MockBrowserAdapter({ page });
    await adapter.connect({ sessionId: "sess_low_conf" });
    const snapshot = await adapter.captureSnapshot({ sessionId: "sess_low_conf" });
    const built = buildStructuredIntent({
      sessionId: "sess_low_conf",
      requestId: "req_low_conf",
      action: { type: "type", target: { name: "Search" }, text: "orders" },
    });
    const lowConfidence: ConfidenceEnvelope = {
      schemaVersion: SCHEMA_VERSION,
      intentId: built.intent.intentId,
      snapshotId: snapshot.snapshotId,
      calibratedScore: 0.75,
      decision: "confirm",
      failClosedReason: "LOW_CONFIDENCE",
      selectedCandidate: null,
      candidates: [],
      thresholds: { executeMin: 0.9, confirmMin: 0.7 },
      policyNotes: ["Score is below the execute threshold."],
    };
    const tightened = applySafetyPreset("readonly-prod", {
      intent: built.intent,
      snapshot,
      envelope: lowConfidence,
    });
    expect(tightened.decision).toBe("reject");
    expect(isMutatingNavigation("javascript:alert(1)")).toBe(true);
    expect(
      (await decide(page, { type: "navigate", url: "javascript:alert(1)" }, { preset: "readonly-prod" })).envelope.decision,
    ).toBe("reject");
    await adapter.disconnect();
  });

  it("blocks percent-encoded mutating URLs for navigate and link clicks", async () => {
    const encodedUrls = [
      "https://example.test/account/%64elete",
      "https://example.test/settings?action=%64elete",
      "https://example.test/checkout%2Fpay",
    ];
    for (const url of encodedUrls) {
      expect(isMutatingNavigation(url), url).toBe(true);
    }

    const page = clonePage({
      elements: [
        ...structuredClone(MCP_TEST_PAGE.elements),
        link("encoded_delete", "Open Account", "/account/%64elete"),
        link("encoded_settings", "Open Settings", "/settings?action=%64elete"),
        link("encoded_checkout", "Open Checkout", "/checkout%2Fpay"),
      ],
    });

    expect(
      (await decide(page, { type: "navigate", url: encodedUrls[0]! }, { preset: "readonly-prod" })).envelope.decision,
    ).toBe("reject");
    expect(
      (await decide(page, { type: "navigate", url: encodedUrls[1]! }, { preset: "readonly-prod" })).envelope.decision,
    ).toBe("reject");
    expect(
      (await decide(page, { type: "navigate", url: encodedUrls[2]! }, { preset: "readonly-prod" })).envelope.decision,
    ).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "Open Account" } }, { preset: "readonly-prod" })).envelope.decision).toBe(
      "reject",
    );
    expect((await decide(page, { type: "click", target: { name: "Open Settings" } }, { preset: "readonly-prod" })).envelope.decision).toBe(
      "reject",
    );
    expect((await decide(page, { type: "click", target: { name: "Open Checkout" } }, { preset: "readonly-prod" })).envelope.decision).toBe(
      "reject",
    );
    expect(isMutatingNavigation("https://example.test/account/%ZZdelete")).toBe(false);
  });

  it("decodes valid percent-encoded mutating segments beside malformed sequences", async () => {
    const mixedMutatingUrls = [
      "https://example.test/account/%ZZ/%64elete",
      "https://example.test/settings?x=%E0%A4%A&action=%64elete",
      "https://example.test/account/%ZZ/%2564elete",
    ];
    for (const url of mixedMutatingUrls) {
      expect(isMutatingNavigation(url), url).toBe(true);
    }
    expect(isMutatingNavigation("https://example.test/docs/%ZZ")).toBe(false);
    expect(
      (await decide(clonePage(), { type: "navigate", url: mixedMutatingUrls[0]! }, { preset: "readonly-prod" }))
        .envelope.decision,
    ).toBe("reject");
    expect(
      (await decide(clonePage(), { type: "navigate", url: mixedMutatingUrls[1]! }, { preset: "readonly-prod" }))
        .envelope.decision,
    ).toBe("reject");
    expect(
      (await decide(clonePage(), { type: "navigate", url: mixedMutatingUrls[2]! }, { preset: "readonly-prod" }))
        .envelope.decision,
    ).toBe("reject");
    expect(
      (await decide(clonePage(), { type: "navigate", url: "https://example.test/docs/%ZZ" }, { preset: "readonly-prod" }))
        .envelope.decision,
    ).toBe("execute");
  });

  it("rejects mutating session actions with zero adapter mutations", async () => {
    const { adapter, session } = createSession({ preset: "readonly-prod" });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const typed = await session.act({
      requestId: "ro-prod-type",
      action: { type: "type", target: { name: "Email" }, text: "a@example.test" },
    });
    const clicked = await session.act({
      requestId: "ro-prod-click",
      action: { type: "click", target: { name: "Continue" } },
    });
    expect(typed.status).toBe("rejected");
    expect(clicked.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });
});

describe("confirm-destructive preset", () => {
  it("allows low-risk read, navigation, and safe interactions under normal confidence gating", async () => {
    const page = clonePage({
      elements: [...structuredClone(MCP_TEST_PAGE.elements), link("docs", "Docs")],
    });
    expect((await decide(page, { type: "click", target: { name: "Continue" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("execute");
    expect((await decide(page, { type: "click", target: { name: "Docs" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("execute");
    expect((await decide(page, { type: "type", target: { name: "Email" }, text: "a@example.test" }, { preset: "confirm-destructive" })).envelope.decision).toBe("execute");
    expect(
      (await decide(page, { type: "navigate", url: "https://example.test/docs" }, { preset: "confirm-destructive" })).envelope.decision,
    ).toBe("execute");
  });

  it("forces confirmation for delete, payment, submit, and account-mutating actions", async () => {
    const page = clonePage({
      elements: [
        ...structuredClone(MCP_TEST_PAGE.elements),
        button("pay", "Pay now"),
        button("submit_continue", "Continue order", { type: "submit" }),
        button("close", "Close account"),
      ],
    });
    expect((await decide(page, { type: "click", target: { name: "Delete" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("confirm");
    expect((await decide(page, { type: "click", target: { name: "Pay now" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("confirm");
    expect((await decide(page, { type: "click", target: { name: "Continue order" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("confirm");
    expect((await decide(page, { type: "click", target: { name: "Close account" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("confirm");
    expect(
      (await decide(page, { type: "navigate", url: "https://example.test/account/delete" }, { preset: "confirm-destructive" })).envelope.decision,
    ).toBe("confirm");
  });

  it("never loosens an existing reject or confirm decision", async () => {
    const page = clonePage({
      elements: [...structuredClone(MCP_TEST_PAGE.elements), button("save_a", "Save"), button("save_b", "Save")],
    });
    expect((await decide(page, { type: "click", target: { name: "Save" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("reject");
    expect((await decide(page, { type: "click", target: { name: "NoSuchControlXYZ" } }, { preset: "confirm-destructive" })).envelope.decision).toBe("reject");
    expect(
      (await decide(page, { type: "click", target: { name: "Continue" } }, { mode: "confirm-all", preset: "confirm-destructive" })).envelope.decision,
    ).toBe("confirm");
  });

  it("declines destructive actions when --approval none is in effect", async () => {
    const approval = new ImmediateDeclineApprovalProvider();
    const { adapter, session } = createSession({ preset: "confirm-destructive", approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const result = await session.act({
      requestId: "cd-delete",
      action: { type: "click", target: { name: "Delete" } },
    });
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("CONFIRMATION_UNAVAILABLE");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });
});

describe("strict-qa preset", () => {
  it("requires confirmation for every mutating action and still allows scroll", async () => {
    const page = clonePage();
    expect((await decide(page, { type: "click", target: { name: "Continue" } }, { preset: "strict-qa" })).envelope.decision).toBe("confirm");
    expect((await decide(page, { type: "type", target: { name: "Email" }, text: "a@example.test" }, { preset: "strict-qa" })).envelope.decision).toBe("confirm");
    expect((await decide(page, { type: "select", target: { name: "Country" }, value: "CN" }, { preset: "strict-qa" })).envelope.decision).toBe("confirm");
    expect(
      (await decide(page, { type: "navigate", url: "https://example.test/docs" }, { preset: "strict-qa" })).envelope.decision,
    ).toBe("confirm");
    expect((await decide(page, { type: "scroll", direction: "down" }, { preset: "strict-qa" })).envelope.decision).toBe("execute");
  });

  it("keeps a read-only mode rejection tighter than strict-qa confirmation", async () => {
    const { envelope } = await decide(
      clonePage(),
      { type: "click", target: { name: "Continue" } },
      { mode: "read-only", preset: "strict-qa" },
    );
    expect(envelope.decision).toBe("reject");
  });

  it("rejects an unknown library preset name", async () => {
    const adapter = new MockBrowserAdapter({ page: MCP_TEST_PAGE });
    await expect(
      createVtbMcpServer({
        adapter,
        allowedOrigins: [ALLOWED_ORIGIN],
        preset: "not-a-preset" as SafetyPreset,
      }),
    ).rejects.toThrow(/Unknown preset: not-a-preset/);
  });

  it("fails closed when creating a server without a trace file", async () => {
    const adapter = new MockBrowserAdapter({ page: MCP_TEST_PAGE });
    await expect(
      createVtbMcpServer({
        adapter,
        allowedOrigins: [ALLOWED_ORIGIN],
        preset: "strict-qa",
      }),
    ).rejects.toThrow(/strict-qa requires a trace file/);
  });

  it("starts when a writable trace file is provided", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vtb-strict-qa-"));
    const adapter = new MockBrowserAdapter({ page: MCP_TEST_PAGE });
    const server = await createVtbMcpServer({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      preset: "strict-qa",
      traceFile: join(dir, "session.jsonl"),
      approval: new ImmediateDeclineApprovalProvider(),
    });
    await server.close();
  });
});

describe("preset interaction with mode", () => {
  it("lets readonly-prod reject mutating clicks even when mode is guarded", async () => {
    const { envelope } = await decide(
      clonePage(),
      { type: "click", target: { name: "Continue" } },
      { mode: "guarded", preset: "readonly-prod" },
    );
    expect(envelope.decision).toBe("reject");
  });

  it("lets confirm-all stay confirm for a safe click under confirm-destructive", async () => {
    const approval = new RecordingApprovalProvider();
    approval.next = "declined";
    const { adapter, session } = createSession({
      approval,
      mode: "confirm-all",
      preset: "confirm-destructive",
    });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const result = await session.act({
      requestId: "mode-preset-1",
      action: { type: "click", target: { name: "Continue" } },
    });
    expect(approval.requests).toHaveLength(1);
    expect(result.status).toBe("canceled");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });
});
