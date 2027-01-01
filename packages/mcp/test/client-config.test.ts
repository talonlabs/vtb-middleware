import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const mcpReadme = readFileSync(join(root, "packages/mcp/README.md"), "utf8");
const rootReadme = readFileSync(join(root, "README.md"), "utf8");

interface McpServerConfig {
  type?: string;
  command?: string;
  args?: unknown;
  env?: Record<string, unknown>;
}

interface McpJsonConfig {
  mcpServers?: Record<string, McpServerConfig>;
}

function extractJsonBlocks(markdown: string): unknown[] {
  const blocks: unknown[] = [];
  const pattern = /```json\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(pattern)) {
    blocks.push(JSON.parse(match[1] ?? ""));
  }
  return blocks;
}

function asClientConfigs(blocks: unknown[]): McpJsonConfig[] {
  return blocks.filter((block): block is McpJsonConfig => {
    return Boolean(block && typeof block === "object" && "mcpServers" in block);
  });
}

function extractTomlBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const pattern = /```toml\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(pattern)) {
    blocks.push(match[1] ?? "");
  }
  return blocks;
}

function parseTomlString(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  throw new Error(`Expected a TOML string, got: ${value}`);
}

function parseTomlStringArray(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
    throw new Error(`Expected a TOML array, got: ${value}`);
  }
  const inner = trimmed.slice(1, -1).trim();
  if (inner.length === 0) {
    return [];
  }
  return inner.split(",").map((item) => parseTomlString(item));
}

interface CodexServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

function parseCodexMcpToml(block: string): CodexServerConfig {
  const config: CodexServerConfig = { env: {} };
  let inEnvTable = false;
  for (const rawLine of block.split("\n")) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    if (line === "[mcp_servers.talon-mcp.env]") {
      inEnvTable = true;
      continue;
    }
    if (line.startsWith("[")) {
      inEnvTable = false;
      continue;
    }
    const separator = line.indexOf("=");
    if (separator < 0) {
      throw new Error(`Invalid TOML assignment: ${line}`);
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (inEnvTable) {
      config.env![key] = parseTomlString(value);
      continue;
    }
    if (key === "command") {
      config.command = parseTomlString(value);
    } else if (key === "args") {
      config.args = parseTomlStringArray(value);
    }
  }
  return config;
}

function assertLaunchArgs(args: string[]): void {
  expect(args.every((item) => typeof item === "string")).toBe(true);
  const joined = args.join(" ");
  expect(joined.includes("@talonlabs/mcp") || joined.includes("packages/mcp/dist/cli.js")).toBe(true);
  expect(joined.includes("--demo") || joined.includes("--allow-origin")).toBe(true);
  if (joined.includes("@talonlabs/mcp")) {
    expect(args).toContain("-p");
    expect(args).toContain("talon-mcp");
    const packageIndex = args.findIndex((item) => item === "@talonlabs/mcp" || item.startsWith("@talonlabs/mcp@"));
    const binaryIndex = args.indexOf("talon-mcp");
    expect(packageIndex).toBeGreaterThanOrEqual(0);
    expect(binaryIndex).toBeGreaterThan(packageIndex);
    expect(args[packageIndex - 1]).toBe("-p");
  }
}

function sectionBetween(markdown: string, start: string, end: string): string {
  const from = markdown.split(start)[1] ?? "";
  return from.split(end)[0] ?? "";
}

describe("MCP client setup snippets", () => {
  it("keeps every JSON fence in the MCP README valid", () => {
    const blocks = extractJsonBlocks(mcpReadme);
    expect(blocks.length).toBeGreaterThanOrEqual(12);
  });

  it("documents Cursor and Claude Desktop configs that launch @talonlabs/mcp", () => {
    const configs = asClientConfigs(extractJsonBlocks(mcpReadme));
    expect(configs.length).toBeGreaterThanOrEqual(11);

    const serialized = JSON.stringify(configs);
    expect(serialized).toContain("@talonlabs/mcp@0.3.1");
    expect(serialized).toContain("@talonlabs/mcp");
    expect(serialized).toContain("--demo");
    expect(serialized).toContain("--allow-origin");
    expect(serialized).toContain("--adapter");
    expect(mcpReadme).toContain(".cursor/mcp.json");
    expect(mcpReadme).toContain("claude_desktop_config.json");
    expect(mcpReadme).toContain("npx -y -p @talonlabs/mcp talon-mcp");
    expect(mcpReadme).toContain("npx -y -p @talonlabs/mcp@0.3.1 talon-mcp");
    expect(mcpReadme).not.toContain(["npx", "-y", "@talonlabs/mcp"].join(" "));
    expect(mcpReadme).not.toMatch(/\bnpx(?:\s+-[^\s]+)*\s+talon-mcp\b/);
    expect(mcpReadme).not.toMatch(/\bnpx(?:\s+-[^\s]+)*\s+talon-playwright-export\b/);
    expect(mcpReadme).toContain("npx playwright install chromium");
    expect(mcpReadme).toContain("VTB_CHROME_PATH");

    for (const config of configs) {
      const servers = Object.values(config.mcpServers ?? {});
      expect(servers.length).toBeGreaterThan(0);
      for (const server of servers) {
        expect(typeof server.command).toBe("string");
        expect(Array.isArray(server.args)).toBe(true);
        assertLaunchArgs(server.args as string[]);
      }
    }
  });

  it("marks Cursor snippets with stdio transport", () => {
    const cursorSection = mcpReadme.split("## Claude Desktop")[0] ?? "";
    const configs = asClientConfigs(extractJsonBlocks(cursorSection));
    expect(configs.length).toBeGreaterThanOrEqual(4);
    for (const config of configs) {
      for (const server of Object.values(config.mcpServers ?? {})) {
        expect(server.type).toBe("stdio");
      }
    }
  });

  it("documents Claude Code configs that launch @talonlabs/mcp over stdio", () => {
    expect(mcpReadme).toContain("## Claude Code");
    expect(mcpReadme).toContain(".mcp.json");
    expect(mcpReadme).toContain("claude mcp add");
    const section = sectionBetween(mcpReadme, "## Claude Code", "## Codex CLI");
    const configs = asClientConfigs(extractJsonBlocks(section));
    expect(configs.length).toBeGreaterThanOrEqual(4);
    for (const config of configs) {
      const servers = Object.values(config.mcpServers ?? {});
      expect(servers.length).toBeGreaterThan(0);
      for (const server of servers) {
        expect(server.type).toBe("stdio");
        expect(typeof server.command).toBe("string");
        expect(Array.isArray(server.args)).toBe(true);
        assertLaunchArgs(server.args as string[]);
      }
    }
    expect(section).toContain("@talonlabs/mcp@0.3.1");
    expect(section).toContain("--demo");
    expect(section).toContain("--allow-origin");
  });

  it("documents Codex CLI TOML configs that launch @talonlabs/mcp", () => {
    expect(mcpReadme).toContain("## Codex CLI");
    expect(mcpReadme).toContain("~/.codex/config.toml");
    expect(mcpReadme).toContain(".codex/config.toml");
    expect(mcpReadme).toContain("codex mcp add");
    const section = sectionBetween(mcpReadme, "## Codex CLI", "## Local and npx usage");
    const blocks = extractTomlBlocks(section);
    expect(blocks.length).toBeGreaterThanOrEqual(4);
    for (const block of blocks) {
      expect(block).toContain("[mcp_servers.talon-mcp]");
      const config = parseCodexMcpToml(block);
      expect(typeof config.command).toBe("string");
      expect(Array.isArray(config.args)).toBe(true);
      assertLaunchArgs(config.args ?? []);
    }
    expect(section).toContain("@talonlabs/mcp@0.3.1");
    expect(section).toContain("--demo");
    expect(section).toContain("--allow-origin");
    expect(section).toContain("VTB_CHROME_PATH");
  });

  it("links the MCP package docs and quickstart from the root README", () => {
    expect(rootReadme).toContain("./packages/mcp/README.md");
    expect(rootReadme).toContain("./examples/mcp-quickstart/README.md");
    expect(rootReadme).toContain("npx -y -p @talonlabs/mcp@0.3.1 talon-mcp --demo");
    expect(rootReadme).not.toContain(["npx", "-y", "@talonlabs/mcp"].join(" "));
    expect(rootReadme).toContain("Claude Code");
    expect(rootReadme).toContain("Codex CLI");
  });
});
