# MCP quickstart

This example starts `@talonlabs/mcp` over stdio, lists its tools, and drives a page through `vtb_observe` and `vtb_act`.

The default `--adapter=auto` path serves [`fixture.html`](./fixture.html) on loopback and launches local Chrome or Chromium through the CDP adapter. If no browser can start, the script falls back to `talon-mcp --demo`.

## Run

From the repository root:

```bash
npm ci
npm run build
npx tsx examples/mcp-quickstart/index.ts
```

Force the offline mock fixture:

```bash
npx tsx examples/mcp-quickstart/index.ts --demo
```

Force a real browser adapter:

```bash
npx tsx examples/mcp-quickstart/index.ts --adapter=cdp
npx tsx examples/mcp-quickstart/index.ts --adapter=playwright
```

CDP needs Chrome or Chromium. Set `VTB_CHROME_PATH` when the executable is not on a standard path. Playwright needs the optional `playwright` package and Chromium:

```bash
npm install --no-save playwright
npx playwright install chromium
```

The published CLI is equivalent:

```bash
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --demo
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --doctor
```

Copy-paste Cursor, Claude Desktop, Claude Code, and Codex CLI configs live in [`packages/mcp/README.md`](../../packages/mcp/README.md).

## Expected output

Successful runs print JSON similar to:

```json
{
  "mode": "cdp",
  "tools": ["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"],
  "navigated": "executed",
  "observed": true,
  "typed": "executed",
  "clicked": "executed",
  "fixtureStatus": "continued"
}
```

`--demo` reports `"mode": "demo"`, `"navigated": "skipped"`, and `"fixtureStatus": "demo"`. The mock fixture still observes Continue, types into Email, and clicks Continue.
