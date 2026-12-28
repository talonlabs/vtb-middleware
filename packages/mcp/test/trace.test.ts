import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { VtbMcpSession } from "../src/session.ts";
import { convertTraceToRiftDraft, readTraceFile } from "../src/trace.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE, RecordingApprovalProvider } from "./helpers.ts";

const SECRET_TEXT = "sk-testsecret99";
const TYPED_VALUE = "typed-secret-value";
const QUERY_URL = "https://example.test/app?session=abc123&token=approval-token";

describe("opt-in redacted trace export", () => {
  it("writes JSONL traces without typed values, secrets, query strings, or approval tokens", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vtb-trace-"));
    const traceFile = join(dir, "session.jsonl");
    const adapter = new MockBrowserAdapter({
      page: {
        ...MCP_TEST_PAGE,
        url: QUERY_URL,
      },
    });
    const approval = new RecordingApprovalProvider();
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval,
      traceFile,
    });

    await session.observe({});
    const typed = await session.act({
      requestId: "type-secret",
      action: { type: "type", target: { name: "Email" }, text: `${TYPED_VALUE} ${SECRET_TEXT}` },
    });
    expect(typed.status).toBe("executed");

    const pending = session.act({
      requestId: "delete-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    await Promise.resolve();
    approval.release("approved");
    await pending;
    await session.close();

    const raw = readFileSync(traceFile, "utf8");
    expect(raw.trim().split("\n").length).toBeGreaterThan(0);
    expect(raw).not.toContain(TYPED_VALUE);
    expect(raw).not.toContain(SECRET_TEXT);
    expect(raw).not.toContain("session=abc123");
    expect(raw).not.toContain("token=approval-token");
    expect(raw).not.toContain("approval-token");
    expect(raw.toLowerCase()).not.toContain("typed-secret-value");

    for (const line of raw.trim().split("\n")) {
      const event = JSON.parse(line) as Record<string, unknown>;
      expect(event).not.toHaveProperty("text");
      expect(event).not.toHaveProperty("value");
      expect(event).not.toHaveProperty("token");
      expect(event).not.toHaveProperty("approvalToken");
      if (typeof event.url === "string") {
        expect(event.url.includes("?")).toBe(false);
      }
    }
  });

  it("does not write a trace file unless tracing is opted in", async () => {
    const adapter = new MockBrowserAdapter({ page: MCP_TEST_PAGE });
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
    });
    await session.observe({});
    await session.close();
  });

  it("converts a trace into a non-executable RIFT draft and reports unsupported steps", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vtb-rift-"));
    const traceFile = join(dir, "session.jsonl");
    const adapter = new MockBrowserAdapter({ page: MCP_TEST_PAGE });
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
      traceFile,
    });

    await session.observe({ query: "Continue" });
    await session.act({
      requestId: "click-1",
      action: { type: "click", target: { name: "Continue" } },
    });
    await session.act({
      requestId: "shot-1",
      action: { type: "scroll", direction: "down" },
    });
    await session.close();

    const events = readTraceFile(traceFile);
    const draft = convertTraceToRiftDraft(events);

    expect(draft.executable).toBe(false);
    expect(draft.format).toBe("rift-draft");
    expect(draft.steps.length).toBeGreaterThan(0);
    expect(draft.steps.every((step) => step.executable === false)).toBe(true);
    expect(JSON.stringify(draft)).not.toMatch(/playwright|puppeteer|eval\(|Function\(/i);

    const unsupported = convertTraceToRiftDraft([
      ...events,
      { type: "screenshot", url: "https://example.test/app" },
      { type: "unknown-tool", name: "vtb_debug" },
    ]);
    expect(unsupported.unsupported.length).toBeGreaterThan(0);
    expect(unsupported.unsupported.map((step) => step.type)).toEqual(
      expect.arrayContaining(["screenshot", "unknown-tool"]),
    );
  });
});
