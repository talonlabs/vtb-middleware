# `@talonlabs/mcp`

Local MCP server that lets coding agents operate a browser through VTB's confidence-gated runtime.

The server composes `VoiceBrowserRuntime` directly. It never wraps `VoiceBrowser.speak()`, so a prompt-injected agent cannot approve a pending high-risk action by sending confirmation-like text through an MCP tool.

## Safety boundary

- Structured actions become `IntentIR` payloads. Safety fields are computed by the server.
- Matcher confidence gates still decide `execute`, `confirm`, or `reject`.
- Agent policy may only tighten those decisions.
- Risky actions wait for an out-of-band local approval window. There is no MCP confirm tool and no auto-approve flag.
- Navigation and page origins must match the operator allowlist.
- After approval, the server recaptures the page and refuses execution if the target label or URL changed.
- CDP and Playwright adapters install a navigation guard for blocked schemes, credential-bearing URLs, redirects, and popups.

`--approval none` immediately declines any action that requires confirmation.

## Library usage

```ts
import { createVtbMcpServer } from "@talonlabs/mcp";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";

const server = await createVtbMcpServer({
  adapter: new MockBrowserAdapter(),
  allowedOrigins: ["https://example.test"],
});
```

The approval provider is injectable only through this local library API. MCP tools cannot supply or replace it.

## CLI

```text
talon-mcp --allow-origin <origin> [--allow-origin <origin> ...]
          [--adapter cdp|playwright|agent-browser]
          [--mode guarded|confirm-all|read-only]
          [--headed]
          [--approval local|none]
          [--trace-file <path>]
          [--demo]
          [--doctor]
```

At least one `--allow-origin` is required unless `--demo` or `--doctor` is set. stdout carries only MCP messages. Diagnostics go to stderr.

`--demo` starts a bundled mock fixture with no API keys and no closed-source modules. `--doctor` prints Node, adapter, and browser readiness diagnostics and does not start the MCP server. `--trace-file` is opt-in and writes redacted JSONL traces.

`vtb_observe` returns compact pages of at most 50 elements and 12,000 bytes. Role, text, and viewport filters are supported. Pagination cursors stay stable for one snapshot and become invalid after a page, snapshot, or filter change.

This package uses `@modelcontextprotocol/server` 2.6.0, which serves both 2026-07-28 and legacy 2025-era stdio clients.
