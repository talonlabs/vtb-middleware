import { MockBrowserAdapter, type MockPage } from "@talonlabs/adapter-spi";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import {
  ImmediateDeclineApprovalProvider,
  type ApprovalProvider,
  type ApprovalRequest,
} from "../src/approval.ts";
import { createVtbMcpServer, type VtbMcpServerHandle } from "../src/server.ts";
import type { VtbMcpResult } from "../src/schemas.ts";

export const ALLOWED_ORIGIN = "https://example.test";

export const MCP_TEST_PAGE: MockPage = {
  url: "https://example.test/app",
  title: "MCP Fixture",
  viewport: { width: 1280, height: 720 },
  scrollX: 0,
  scrollY: 0,
  elements: [
    {
      elementId: "el_search",
      fingerprint: "fp_search",
      role: "textbox",
      accessibleName: "Search",
      text: "",
      tagName: "input",
      attributes: { id: "search", type: "search" },
      boundingBox: { x: 24, y: 24, width: 240, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
      value: "",
    },
    {
      elementId: "el_email",
      fingerprint: "fp_email",
      role: "textbox",
      accessibleName: "Email",
      text: "",
      tagName: "input",
      attributes: { id: "email", type: "email" },
      boundingBox: { x: 24, y: 72, width: 240, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
      value: "",
    },
    {
      elementId: "el_country",
      fingerprint: "fp_country",
      role: "combobox",
      accessibleName: "Country",
      text: "United States",
      tagName: "select",
      attributes: { id: "country" },
      boundingBox: { x: 24, y: 120, width: 240, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
      value: "US",
      options: ["US", "CN", "DE"],
    },
    {
      elementId: "el_continue",
      fingerprint: "fp_continue",
      role: "button",
      accessibleName: "Continue",
      text: "Continue",
      tagName: "button",
      attributes: { id: "continue" },
      boundingBox: { x: 24, y: 168, width: 96, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
    {
      elementId: "el_delete",
      fingerprint: "fp_delete",
      role: "button",
      accessibleName: "Delete",
      text: "Delete",
      tagName: "button",
      attributes: { id: "delete" },
      boundingBox: { x: 24, y: 216, width: 96, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
  ],
};

export class RecordingApprovalProvider implements ApprovalProvider {
  readonly requests: ApprovalRequest[] = [];
  next: "approved" | "declined" = "approved";
  delayMs = 0;
  private waiter: ((value: "approved" | "declined") => void) | null = null;
  hold = false;

  async request(input: ApprovalRequest, signal: AbortSignal): Promise<"approved" | "declined"> {
    this.requests.push(input);
    if (this.hold) {
      return await new Promise((resolve) => {
        if (signal.aborted) {
          resolve("declined");
          return;
        }
        this.waiter = resolve;
        signal.addEventListener("abort", () => resolve("declined"), { once: true });
      });
    }
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    return this.next;
  }

  release(value: "approved" | "declined" = "approved"): void {
    this.waiter?.(value);
    this.waiter = null;
  }

  async close(): Promise<void> {
    this.release("declined");
  }
}

export async function startTestServer(options: {
  adapter?: MockBrowserAdapter;
  approval?: ApprovalProvider;
  mode?: "guarded" | "confirm-all" | "read-only";
  executeDelayMs?: number;
} = {}): Promise<{
  adapter: MockBrowserAdapter;
  server: VtbMcpServerHandle;
  client: Client;
  close: () => Promise<void>;
}> {
  const adapter =
    options.adapter ??
    new MockBrowserAdapter({
      page: MCP_TEST_PAGE,
      executeDelayMs: options.executeDelayMs,
    });
  const server = await createVtbMcpServer({
    adapter,
    allowedOrigins: [ALLOWED_ORIGIN],
    mode: options.mode,
    approval: options.approval ?? new ImmediateDeclineApprovalProvider(),
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "vtb-mcp-test", version: "0.0.0" });
  await client.connect(clientTransport);
  return {
    adapter,
    server,
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

export function structured(result: { structuredContent?: unknown }): VtbMcpResult {
  return result.structuredContent as VtbMcpResult;
}
