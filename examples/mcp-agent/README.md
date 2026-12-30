# MCP agent example

This example runs a coding-agent workflow against the bundled VTB MCP demo. It needs no API keys, no browser install, and no closed-source modules.

## Run

From the repository root:

```bash
npm install
npm run build
npx tsx examples/mcp-agent/index.ts
```

The script starts an in-memory `@talonlabs/mcp` server with the mock adapter, observes the Continue button, types into Email, and clicks Continue.

Expected result:

- `observed`: `true`
- `typed`: `executed`
- `clicked`: `executed`

## Bundled CLI demo

```bash
npx tsx packages/mcp/src/cli.ts --demo
npx tsx packages/mcp/src/cli.ts --doctor
```

`--demo` serves MCP on stdio with the mock fixture. `--doctor` prints Node, adapter, and browser readiness diagnostics. Diagnostics never share the MCP stdout channel when the server is running.

To spawn the same server from an MCP client and drive a local HTML fixture in Chrome, see the [MCP quickstart](../mcp-quickstart/README.md). Cursor, Claude Desktop, Claude Code, and Codex CLI configs are in [`@talonlabs/mcp`](../../packages/mcp/README.md).
