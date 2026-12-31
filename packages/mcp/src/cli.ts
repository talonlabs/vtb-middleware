#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import { ImmediateDeclineApprovalProvider, LocalApprovalProvider } from "./approval.js";
import { loadCliAdapter } from "./adapters.js";
import { parseCliOptions, usage } from "./cli-options.js";
import { DEMO_ORIGIN, MCP_DEMO_PAGE } from "./demo.js";
import { runDoctor } from "./doctor.js";
import { createVtbMcpRuntime } from "./server.js";

async function main(): Promise<void> {
  if (process.argv.slice(2).some((arg) => arg === "--help" || arg === "-h")) {
    console.error(usage());
    process.exit(0);
  }
  const options = parseCliOptions(process.argv.slice(2));
  if (options.doctor) {
    const code = await runDoctor((text) => {
      process.stdout.write(text);
    });
    process.exit(code);
  }

  const adapter = options.demo
    ? new MockBrowserAdapter({ page: MCP_DEMO_PAGE })
    : await loadCliAdapter(options.adapter === "mock" ? "cdp" : options.adapter);
  const runtime = await createVtbMcpRuntime({
    adapter,
    allowedOrigins: options.allowedOrigins.length > 0 ? options.allowedOrigins : [DEMO_ORIGIN],
    mode: options.mode,
    ...(options.preset ? { preset: options.preset } : {}),
    headless: !options.headed,
    approval:
      options.approval === "none"
        ? new ImmediateDeclineApprovalProvider()
        : new LocalApprovalProvider(),
    ...(options.traceFile ? { traceFile: options.traceFile } : {}),
  });

  const handle = serveStdio(() => runtime.server);
  console.error(options.demo ? "talon-mcp demo listening on stdio" : "talon-mcp listening on stdio");

  const shutdown = async () => {
    await handle.close();
    await runtime.close();
    process.exit(0);
  };
  process.on("SIGINT", () => {
    void shutdown();
  });
  process.on("SIGTERM", () => {
    void shutdown();
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Failed to start talon-mcp.";
  console.error(message);
  process.exit(1);
});
