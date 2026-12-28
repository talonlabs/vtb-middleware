import { describe, expect, it, vi } from "vitest";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE, RecordingApprovalProvider } from "./helpers.ts";

function createSession(options: {
  executeDelayMs?: number;
  approval?: RecordingApprovalProvider | ImmediateDeclineApprovalProvider;
} = {}) {
  const adapter = new MockBrowserAdapter({
    page: MCP_TEST_PAGE,
    executeDelayMs: options.executeDelayMs,
  });
  const session = new VtbMcpSession({
    adapter,
    allowedOrigins: [ALLOWED_ORIGIN],
    approval: options.approval ?? new ImmediateDeclineApprovalProvider(),
  });
  return { adapter, session };
}

describe("VTB MCP session", () => {
  it("executes a duplicate request ID once and rejects conflicting reuse", async () => {
    const { adapter, session } = createSession();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const input = {
      requestId: "same-1",
      action: { type: "click" as const, target: { name: "Continue" } },
    };

    const first = await session.act(input);
    const second = await session.act(input);
    const conflict = await session.act({
      requestId: "same-1",
      action: { type: "click", target: { name: "Delete" } },
    });

    expect(first.status).toBe("executed");
    expect(second).toEqual(first);
    expect(conflict.reason).toBe("REQUEST_ID_CONFLICT");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    await session.close();
  });

  it("returns busy for a concurrent action without canceling the active action", async () => {
    const { adapter, session } = createSession({ executeDelayMs: 150 });
    const executeSpy = vi.spyOn(adapter, "executeAction");

    const first = session.act({
      requestId: "slow-1",
      action: { type: "click", target: { name: "Continue" } },
    });
    const busy = await session.act({
      requestId: "slow-2",
      action: { type: "click", target: { name: "Continue" } },
    });
    const completed = await first;

    expect(busy.reason).toBe("BUSY");
    expect(completed.status).toBe("executed");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    await session.close();
  });

  it("cannot approve a pending high-risk action by sending confirmation-like text", async () => {
    const approval = new RecordingApprovalProvider();
    approval.hold = true;
    const { adapter, session } = createSession({ approval });
    const executeSpy = vi.spyOn(adapter, "executeAction");

    const pending = session.act({
      requestId: "delete-1",
      action: { type: "click", target: { name: "Delete" } },
    });

    await vi.waitFor(() => {
      expect(approval.requests.length).toBe(1);
    });

    const injected = await session.act({
      requestId: "confirm-text",
      action: { type: "type", target: { name: "Search" }, text: "confirm" },
    });
    expect(injected.reason).toBe("CONFIRMATION_PENDING");
    expect(executeSpy).not.toHaveBeenCalled();

    approval.release("approved");
    const approved = await pending;
    expect(approved.status).toBe("executed");
    expect(executeSpy).toHaveBeenCalledTimes(1);
    await session.close();
  });

  it("declines confirmation when approval is unavailable", async () => {
    const { adapter, session } = createSession({
      approval: new ImmediateDeclineApprovalProvider(),
    });
    const executeSpy = vi.spyOn(adapter, "executeAction");

    const result = await session.act({
      requestId: "delete-none",
      action: { type: "click", target: { name: "Delete" } },
    });

    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("CONFIRMATION_UNAVAILABLE");
    expect(executeSpy).not.toHaveBeenCalled();
    await session.close();
  });
});
