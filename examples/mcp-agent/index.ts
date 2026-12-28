import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import {
  createVtbMcpServer,
  ImmediateDeclineApprovalProvider,
  MCP_DEMO_PAGE,
  DEMO_ORIGIN,
} from "@talonlabs/mcp";

export interface McpAgentExampleResult {
  observed: boolean;
  typed: string;
  clicked: string;
  usedPrivateModules: boolean;
}

function structuredStatus(result: { structuredContent?: unknown }): string {
  const payload = result.structuredContent as { status?: string } | undefined;
  return payload?.status ?? "error";
}

export async function runMcpAgentExample(): Promise<McpAgentExampleResult> {
  const adapter = new MockBrowserAdapter({ page: MCP_DEMO_PAGE });
  const server = await createVtbMcpServer({
    adapter,
    allowedOrigins: [DEMO_ORIGIN],
    approval: new ImmediateDeclineApprovalProvider(),
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "vtb-mcp-agent-example", version: "0.0.0" });
  await client.connect(clientTransport);

  try {
    const observed = await client.callTool({
      name: "vtb_observe",
      arguments: { query: "Continue", viewport: true },
    });
    const observation = observed.structuredContent as { elements?: Array<{ name: string }> };
    const typed = await client.callTool({
      name: "vtb_act",
      arguments: {
        requestId: "example-type-1",
        action: { type: "type", target: { name: "Email", role: "textbox" }, text: "agent@example.test" },
      },
    });
    const clicked = await client.callTool({
      name: "vtb_act",
      arguments: {
        requestId: "example-click-1",
        action: { type: "click", target: { name: "Continue", role: "button" } },
      },
    });

    return {
      observed: Boolean(observation.elements?.some((element) => element.name === "Continue")),
      typed: structuredStatus(typed),
      clicked: structuredStatus(clicked),
      usedPrivateModules: false,
    };
  } finally {
    await client.close();
    await server.close();
  }
}

async function main(): Promise<void> {
  const result = await runMcpAgentExample();
  console.log(JSON.stringify(result, null, 2));
}

const isDirectRun = process.argv[1]?.includes("examples/mcp-agent");
if (isDirectRun) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "MCP agent example failed.";
    console.error(message);
    process.exit(1);
  });
}
