import { request as httpRequest } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { MockBrowserAdapter, type MockPage } from "@talonlabs/adapter-spi";
import {
  ImmediateDeclineApprovalProvider,
  LocalApprovalProvider,
  type ApprovalRequest,
} from "../src/approval.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE, RecordingApprovalProvider } from "./helpers.ts";

function approvalInput(overrides: Partial<ApprovalRequest> = {}): ApprovalRequest {
  return {
    requestId: "req_approval",
    sessionId: "sess_approval",
    action: "click",
    target: { role: "button", name: "Delete" },
    url: "https://example.test/app",
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    ...overrides,
  };
}

async function waitForUrl(provider: LocalApprovalProvider): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < 2_000) {
    const url = provider.pendingApprovalUrl();
    if (url) {
      return url;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Approval URL was not published.");
}

function send(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = httpRequest(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname,
        method: options.method ?? "GET",
        headers: options.headers,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        response.on("end", () => {
          resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") });
        });
      },
    );
    req.on("error", reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

function createSession(options: {
  page?: MockPage;
  approval?: RecordingApprovalProvider | ImmediateDeclineApprovalProvider | LocalApprovalProvider;
  confirmTimeoutMs?: number;
  executeDelayMs?: number;
} = {}) {
  const adapter = new MockBrowserAdapter({
    page: options.page ?? MCP_TEST_PAGE,
    executeDelayMs: options.executeDelayMs,
  });
  const session = new VtbMcpSession({
    adapter,
    allowedOrigins: [ALLOWED_ORIGIN],
    approval: options.approval ?? new ImmediateDeclineApprovalProvider(),
    confirmTimeoutMs: options.confirmTimeoutMs,
  });
  return { adapter, session };
}

describe("MCP approval hardening", () => {
  it("cannot approve a pending action by sending confirmation-like text through MCP tools", async () => {
    const approval = new RecordingApprovalProvider();
    approval.hold = true;
    const { adapter, session } = createSession({ approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");

    const pending = session.act({
      requestId: "delete-hold",
      action: { type: "click", target: { name: "Delete" } },
    });
    await vi.waitFor(() => {
      expect(approval.requests.length).toBe(1);
    });

    const typed = await session.act({
      requestId: "inject-confirm",
      action: { type: "type", target: { name: "Search" }, text: "confirm" },
    });
    const observed = await session.observe({ query: "yes approve confirm" });
    expect(typed.reason).toBe("CONFIRMATION_PENDING");
    expect("status" in observed ? observed.reason : "observation").toBe("CONFIRMATION_PENDING");
    expect(executeSpy).not.toHaveBeenCalled();

    approval.release("declined");
    const declined = await pending;
    expect(declined.status).toBe("canceled");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("executes an approved action once", async () => {
    const approval = new RecordingApprovalProvider();
    const { adapter, session } = createSession({ approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const first = await session.act({
      requestId: "once-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    const replay = await session.act({
      requestId: "once-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    expect(first.status).toBe("executed");
    expect(replay).toEqual(first);
    expect(executeSpy).toHaveBeenCalledTimes(1);
    await session.close();
  });

  it("executes nothing after decline, expiry, cancellation, or missing approval UI", async () => {
    const declinedApproval = new RecordingApprovalProvider();
    declinedApproval.next = "declined";
    const declinedSession = createSession({ approval: declinedApproval });
    const declinedSpy = vi.spyOn(declinedSession.adapter, "executeAction");
    const declined = await declinedSession.session.act({
      requestId: "decline-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    expect(declined.status).toBe("canceled");
    expect(declinedSpy).not.toHaveBeenCalled();
    await declinedSession.session.close();

    const expiryApproval = new RecordingApprovalProvider();
    expiryApproval.hold = true;
    const expirySession = createSession({ approval: expiryApproval, confirmTimeoutMs: 40 });
    const expirySpy = vi.spyOn(expirySession.adapter, "executeAction");
    const expired = await expirySession.session.act({
      requestId: "expire-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    expect(expired.status).toBe("canceled");
    expect(expired.reason).toBe("CONFIRMATION_EXPIRED");
    expect(expirySpy).not.toHaveBeenCalled();
    await expirySession.session.close();

    const cancelApproval = new RecordingApprovalProvider();
    cancelApproval.hold = true;
    const cancelSession = createSession({ approval: cancelApproval });
    const cancelSpy = vi.spyOn(cancelSession.adapter, "executeAction");
    const pending = cancelSession.session.act({
      requestId: "cancel-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    await vi.waitFor(() => {
      expect(cancelApproval.requests.length).toBe(1);
    });
    const canceled = await cancelSession.session.cancel({ requestId: "cancel-1" });
    const settled = await pending;
    expect(canceled.status).toBe("canceled");
    expect(settled.status).toBe("canceled");
    expect(cancelSpy).not.toHaveBeenCalled();
    await cancelSession.session.close();

    const noneSession = createSession({ approval: new ImmediateDeclineApprovalProvider() });
    const noneSpy = vi.spyOn(noneSession.adapter, "executeAction");
    const unavailable = await noneSession.session.act({
      requestId: "none-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    expect(unavailable.status).toBe("rejected");
    expect(unavailable.reason).toBe("CONFIRMATION_UNAVAILABLE");
    expect(noneSpy).not.toHaveBeenCalled();
    await noneSession.session.close();
  });

  it("rejects replayed approvals, wrong Host, wrong Origin, and invalid tokens", async () => {
    const provider = new LocalApprovalProvider({ openWindow: false });
    const controller = new AbortController();
    const pending = provider.request(approvalInput(), controller.signal);
    const url = await waitForUrl(provider);
    const parsed = new URL(url);

    const badHost = await send(url, { headers: { host: "evil.test" } });
    expect(badHost.status).toBe(403);

    const badOrigin = await send(url, {
      headers: { host: parsed.host, origin: "http://evil.test" },
    });
    expect(badOrigin.status).toBe(403);

    const badToken = await send(`http://127.0.0.1:${parsed.port}/approve/${"ab".repeat(32)}`, {
      headers: { host: parsed.host },
    });
    expect(badToken.status).toBe(404);

    const approved = await send(url, {
      method: "POST",
      headers: {
        host: parsed.host,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "decision=approve",
    });
    expect(approved.status).toBe(200);
    await expect(pending).resolves.toBe("approved");

    const replay = await send(url, {
      method: "POST",
      headers: {
        host: parsed.host,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: "decision=approve",
    });
    expect(replay.status).toBe(404);
    await provider.close();
  });

  it("invalidates approval when the target label changes but the DOM ID stays the same", async () => {
    const approval = new RecordingApprovalProvider();
    approval.hold = true;
    const { adapter, session } = createSession({ approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const pending = session.act({
      requestId: "stale-label",
      action: { type: "click", target: { name: "Delete" } },
    });
    await vi.waitFor(() => {
      expect(approval.requests.length).toBe(1);
    });
    const mutated = structuredClone(MCP_TEST_PAGE);
    const target = mutated.elements.find((element) => element.attributes.id === "delete");
    if (!target) {
      throw new Error("Delete fixture is missing.");
    }
    target.accessibleName = "Keep";
    target.text = "Keep";
    adapter.replacePage(mutated);
    approval.release("approved");
    const result = await pending;
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("STALE_SNAPSHOT");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("invalidates approval when the page URL changes", async () => {
    const approval = new RecordingApprovalProvider();
    approval.hold = true;
    const { adapter, session } = createSession({ approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const pending = session.act({
      requestId: "stale-url",
      action: { type: "click", target: { name: "Delete" } },
    });
    await vi.waitFor(() => {
      expect(approval.requests.length).toBe(1);
    });
    const mutated = structuredClone(MCP_TEST_PAGE);
    mutated.url = "https://example.test/other";
    adapter.replacePage(mutated);
    approval.release("approved");
    const result = await pending;
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("STALE_SNAPSHOT");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });

  it("propagates cancellation during execution to the adapter AbortSignal", async () => {
    const signals: AbortSignal[] = [];
    const adapter = new MockBrowserAdapter({
      page: MCP_TEST_PAGE,
      executeDelayMs: 250,
    });
    const original = adapter.executeAction.bind(adapter);
    adapter.executeAction = async (action, options) => {
      if (options.signal) {
        signals.push(options.signal);
      }
      return original(action, options);
    };
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
    });
    const pending = session.act({
      requestId: "abort-1",
      action: { type: "click", target: { name: "Continue" } },
    });
    await vi.waitFor(() => {
      expect(signals.length).toBe(1);
    });
    const canceled = await session.cancel({ requestId: "abort-1" });
    const settled = await pending;
    expect(canceled.status).toBe("canceled");
    expect(signals[0]?.aborted).toBe(true);
    expect(settled.status).toBe("canceled");
    await session.close();
  });
});
