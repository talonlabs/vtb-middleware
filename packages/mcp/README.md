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
- CDP and Playwright adapters install a navigation guard for blocked schemes, credential-bearing URLs, redirects, popups, and cross-origin link, script, or form navigations. Playwright Chromium intercepts each redirect hop in flight through CDP `Fetch` and fails a disallowed hop before that origin is requested.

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

Pass `preset` to tighten the default guarded policy:

```ts
const server = await createVtbMcpServer({
  adapter: new MockBrowserAdapter(),
  allowedOrigins: ["https://example.test"],
  preset: "confirm-destructive",
});
```

Presets may only tighten decisions. They never auto-approve an action or loosen confidence or origin gates.

## CLI

The published package exposes `talon-mcp` for the stdio server and `talon-playwright-export` for converting recorded traces into Playwright tests. `npx -y -p @talonlabs/mcp talon-mcp` and `npx -y -p @talonlabs/mcp@0.3.1 talon-mcp` both run `talon-mcp`.

```text
talon-mcp --allow-origin <origin> [--allow-origin <origin> ...]
          [--adapter cdp|playwright|agent-browser]
          [--mode guarded|confirm-all|read-only]
          [--preset readonly-prod|confirm-destructive|strict-qa]
          [--headed]
          [--approval local|none]
          [--trace-file <path>]
          [--demo]
          [--doctor]
```

`--help` and `-h` print this usage on stderr and exit 0.

At least one `--allow-origin` is required unless `--demo` or `--doctor` is set. Allowed origins must be exact HTTPS origins, or HTTP origins on loopback hosts such as `http://127.0.0.1:4173`. stdout carries only MCP messages. Diagnostics go to stderr.

The default adapter is `cdp`. `--demo` starts a bundled mock fixture with no API keys and no closed-source modules. `--doctor` prints Node, adapter, and browser readiness diagnostics and does not start the MCP server. `--trace-file` is opt-in and writes redacted JSONL traces.

`--preset` enables a built-in safety policy on top of `--mode`. Unknown preset names print an error on stderr and exit non-zero. Presets only tighten the core safety boundary.

| Preset | Behavior |
| --- | --- |
| `readonly-prod` | Allows observe, scroll, search typing, observational clicks such as links and tabs, and allowlisted read navigation. Blocks form fills, selects, mutating clicks, and non-read navigation. Ambiguous targets fail closed. |
| `confirm-destructive` | Allows low-risk read, navigation, and safe interactions under the normal confidence gate. Forces out-of-band confirmation for destructive, form-submit, delete, payment, and account-mutating actions. |
| `strict-qa` | Requires confirmation for every mutating action, including navigation. Requires `--trace-file` and checks that the trace path is writable before the server starts. |

`--mode` and `--approval` still apply. When both `--mode` and `--preset` are set, the stricter decision wins. `--approval none` immediately declines any action that a preset raises to confirmation.

## Playwright spec export

Recorded traces can be converted into a runnable `@playwright/test` file. The exporter accepts MCP `--trace-file` JSONL events and richer voice or BDD step traces that include spoken text, `IntentIR` fields, observed roles or labels, and URLs.

```ts
import { exportPlaywrightSpec, readTraceFile } from "@talonlabs/mcp";

const spec = exportPlaywrightSpec(readTraceFile("session.jsonl"), {
  testName: "recorded session",
});
```

Each executed step keeps its original spoken or BDD description as a comment above the generated Playwright call (`page.goto`, `page.getByRole`, `page.getByLabel`, `page.getByText`, `.click()`, `.fill()`, and similar). Rejected, canceled, and unexecuted actions are omitted by default. Pass `{ includeSkipped: true }` to keep them as comments.

Typed values that were redacted from the trace, or that look like secrets or PII, become `process.env.VTB_TYPE_VALUE ?? ""`. The generated file does not embed passwords, tokens, or other secrets.

From a source checkout or an installed package:

```bash
npx -y -p @talonlabs/mcp@0.3.1 talon-playwright-export --trace-file session.jsonl --out recorded.spec.ts
npx -y -p @talonlabs/mcp@0.3.1 talon-playwright-export --trace-file session.jsonl --out recorded.spec.ts --include-skipped
```

`vtb_observe` returns compact pages of at most 50 elements and 12,000 bytes. Role, text, and viewport filters are supported. Pagination cursors stay stable for one snapshot and become invalid after a page, snapshot, or filter change.

This package uses `@modelcontextprotocol/server` 2.6.0, which serves both 2026-07-28 and legacy 2025-era stdio clients.

The four MCP tools are `vtb_observe`, `vtb_act`, `vtb_status`, and `vtb_cancel`.

## Browser prerequisites

Requires Node.js >= 20.

| Adapter | What to install | Notes |
| --- | --- | --- |
| `cdp` (CLI default) | Local Chrome or Chromium | The CLI launches a browser. Set `VTB_CHROME_PATH`, `CHROME_PATH`, or `CHROMIUM_PATH` when the executable is not on a standard path. The CLI does not accept a CDP endpoint flag. |
| `playwright` | `playwright` plus Chromium | `playwright` is an optional peer of `@talonlabs/adapter-playwright`. Install it next to the MCP server, then run `npx playwright install chromium`. |
| `agent-browser` | Agent Browser CLI | Use this only when that runtime is already available. |
| `--demo` | None | In-memory mock fixture. Use this for client setup checks and offline environments. |

`--doctor` reports whether Node, the adapters, and a Chrome or Chromium executable are ready:

```bash
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --doctor
```

## Cursor

Create `.cursor/mcp.json` in the project, or `~/.cursor/mcp.json` for every project. Restart or reload MCP after saving.

Demo server, no browser required:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "-p", "@talonlabs/mcp@0.3.1", "talon-mcp", "--demo"]
    }
  }
}
```

Real browser with the default CDP adapter. Replace the origin with the site the agent may open:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "-p",
        "@talonlabs/mcp@0.3.1",
        "talon-mcp",
        "--adapter",
        "cdp",
        "--allow-origin",
        "https://example.com"
      ],
      "env": {
        "VTB_CHROME_PATH": "/usr/bin/google-chrome"
      }
    }
  }
}
```

Playwright adapter:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "-p",
        "@talonlabs/mcp@0.3.1",
        "talon-mcp",
        "--adapter",
        "playwright",
        "--allow-origin",
        "https://example.com"
      ]
    }
  }
}
```

Unpinned latest published package:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "-p", "@talonlabs/mcp", "talon-mcp", "--demo"]
    }
  }
}
```

From a source checkout of `talonlabs/vtb-middleware`, build first (`npm ci && npm run build`), then point Cursor at the compiled CLI:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "node",
      "args": [
        "${workspaceFolder}/packages/mcp/dist/cli.js",
        "--demo"
      ]
    }
  }
}
```

## Claude Desktop

Edit `claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Linux: `~/.config/Claude/claude_desktop_config.json`

Quit and reopen Claude Desktop after saving. If `npx` is not on the app `PATH`, set `command` to the absolute path of `npx`.

Demo server:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "command": "npx",
      "args": ["-y", "-p", "@talonlabs/mcp@0.3.1", "talon-mcp", "--demo"]
    }
  }
}
```

Real browser with CDP:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "-p",
        "@talonlabs/mcp@0.3.1",
        "talon-mcp",
        "--adapter",
        "cdp",
        "--allow-origin",
        "https://example.com"
      ],
      "env": {
        "VTB_CHROME_PATH": "/usr/bin/google-chrome"
      }
    }
  }
}
```

Playwright adapter:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "-p",
        "@talonlabs/mcp@0.3.1",
        "talon-mcp",
        "--adapter",
        "playwright",
        "--allow-origin",
        "https://example.com"
      ]
    }
  }
}
```

## Claude Code

Claude Code reads project servers from `.mcp.json` in the repository root. Local and user scopes live in `~/.claude.json`. After saving a project file, start a new Claude Code session and approve the server if prompted. Use `/mcp` to confirm that `talon-mcp` is connected.

Register the demo server from the CLI:

```bash
claude mcp add --transport stdio --scope project talon-mcp -- npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --demo
```

The `--` separator keeps Claude Code from parsing the server flags. `--scope project` writes `.mcp.json`. Omit it to keep the server private to the current project.

Demo server, no browser required:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "-p", "@talonlabs/mcp@0.3.1", "talon-mcp", "--demo"]
    }
  }
}
```

Real browser with the default CDP adapter. Replace the origin with the site the agent may open:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "-p",
        "@talonlabs/mcp@0.3.1",
        "talon-mcp",
        "--adapter",
        "cdp",
        "--allow-origin",
        "https://example.com"
      ],
      "env": {
        "VTB_CHROME_PATH": "/usr/bin/google-chrome"
      }
    }
  }
}
```

Playwright adapter:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "-p",
        "@talonlabs/mcp@0.3.1",
        "talon-mcp",
        "--adapter",
        "playwright",
        "--allow-origin",
        "https://example.com"
      ]
    }
  }
}
```

From a source checkout of `talonlabs/vtb-middleware`, build first (`npm ci && npm run build`), then point Claude Code at the compiled CLI. `${CLAUDE_PROJECT_DIR:-.}` resolves the project root when Claude Code expands variables in `.mcp.json`:

```json
{
  "mcpServers": {
    "talon-mcp": {
      "type": "stdio",
      "command": "node",
      "args": [
        "${CLAUDE_PROJECT_DIR:-.}/packages/mcp/dist/cli.js",
        "--demo"
      ]
    }
  }
}
```

## Codex CLI

Codex CLI stores MCP servers in `~/.codex/config.toml`. A trusted project can also use `.codex/config.toml`. The ChatGPT desktop app, Codex CLI, and IDE extension share this configuration. After saving, run `codex mcp list` or `/mcp` in the TUI to confirm that `talon-mcp` is connected.

Register the demo server from the CLI:

```bash
codex mcp add talon-mcp -- npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --demo
```

Demo server, no browser required:

```toml
[mcp_servers.talon-mcp]
command = "npx"
args = ["-y", "-p", "@talonlabs/mcp@0.3.1", "talon-mcp", "--demo"]
```

Real browser with the default CDP adapter. Replace the origin with the site the agent may open:

```toml
[mcp_servers.talon-mcp]
command = "npx"
args = ["-y", "-p", "@talonlabs/mcp@0.3.1", "talon-mcp", "--adapter", "cdp", "--allow-origin", "https://example.com"]

[mcp_servers.talon-mcp.env]
VTB_CHROME_PATH = "/usr/bin/google-chrome"
```

Playwright adapter:

```toml
[mcp_servers.talon-mcp]
command = "npx"
args = ["-y", "-p", "@talonlabs/mcp@0.3.1", "talon-mcp", "--adapter", "playwright", "--allow-origin", "https://example.com"]
```

From a source checkout of `talonlabs/vtb-middleware`, build first (`npm ci && npm run build`), then point Codex at the compiled CLI:

```toml
[mcp_servers.talon-mcp]
command = "node"
args = ["packages/mcp/dist/cli.js", "--demo"]
```

## Local and npx usage

```bash
npx -y -p @talonlabs/mcp talon-mcp --demo
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --demo
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --doctor
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --adapter cdp --allow-origin https://example.com
npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --adapter playwright --allow-origin http://127.0.0.1:4173
```

After a global or local install, the same flags work with `talon-mcp`:

```bash
npm install -g @talonlabs/mcp@0.3.1
talon-mcp --demo
```

From a source checkout:

```bash
npm ci
npm run build
node packages/mcp/dist/cli.js --demo
node packages/mcp/dist/cli.js --doctor
node packages/mcp/dist/cli.js --adapter cdp --allow-origin http://127.0.0.1:4173
```

`--approval none` is useful for unattended smoke runs. Leave the default `--approval local` when a person can approve high-risk actions. `--demo` defaults to `--approval none`; pass `--approval local` with `--demo` when a pending high-risk action should wait for out-of-band approval.

## Quickstart

- Bundled mock agent workflow: [`examples/mcp-agent`](../../examples/mcp-agent/README.md)
- stdio client that lists tools and drives a local HTML fixture in Chrome, with a `--demo` fallback: [`examples/mcp-quickstart`](../../examples/mcp-quickstart/README.md)
- Reproducible stdio benchmark across observe, navigation, extraction, and safety scenarios: `node scripts/bench-mcp.mjs --out bench-mcp-out`
