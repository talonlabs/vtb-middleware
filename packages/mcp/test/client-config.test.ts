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

describe("MCP client setup snippets", () => {
  it("keeps every JSON fence in the MCP README valid", () => {
    const blocks = extractJsonBlocks(mcpReadme);
    expect(blocks.length).toBeGreaterThanOrEqual(8);
  });

  it("documents Cursor and Claude Desktop configs that launch @talonlabs/mcp", () => {
    const configs = asClientConfigs(extractJsonBlocks(mcpReadme));
    expect(configs.length).toBeGreaterThanOrEqual(7);

    const serialized = JSON.stringify(configs);
    expect(serialized).toContain("@talonlabs/mcp@0.2.0");
    expect(serialized).toContain("@talonlabs/mcp");
    expect(serialized).toContain("--demo");
    expect(serialized).toContain("--allow-origin");
    expect(serialized).toContain("--adapter");
    expect(mcpReadme).toContain(".cursor/mcp.json");
    expect(mcpReadme).toContain("claude_desktop_config.json");
    expect(mcpReadme).toContain("npx -y @talonlabs/mcp");
    expect(mcpReadme).toContain("npx playwright install chromium");
    expect(mcpReadme).toContain("VTB_CHROME_PATH");

    for (const config of configs) {
      const servers = Object.values(config.mcpServers ?? {});
      expect(servers.length).toBeGreaterThan(0);
      for (const server of servers) {
        expect(typeof server.command).toBe("string");
        expect(Array.isArray(server.args)).toBe(true);
        const args = server.args as unknown[];
        expect(args.every((item) => typeof item === "string")).toBe(true);
        const joined = args.join(" ");
        expect(
          joined.includes("@talonlabs/mcp") || joined.includes("packages/mcp/dist/cli.js"),
        ).toBe(true);
        expect(joined.includes("--demo") || joined.includes("--allow-origin")).toBe(true);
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

  it("links the MCP package docs and quickstart from the root README", () => {
    expect(rootReadme).toContain("./packages/mcp/README.md");
    expect(rootReadme).toContain("./examples/mcp-quickstart/README.md");
    expect(rootReadme).toContain("npx -y @talonlabs/mcp");
  });
});
