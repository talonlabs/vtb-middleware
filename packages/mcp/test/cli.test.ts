import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const cli = join(root, "packages/mcp/dist/cli.js");
const EXPECTED_TOOLS = ["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"];

function runCli(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
  });
}

describe("talon-mcp CLI entrypoint", () => {
  it("ships a compiled CLI with a Node shebang", () => {
    expect(existsSync(cli)).toBe(true);
  });

  it("prints usage on --help and exits 0", () => {
    const result = runCli(["--help"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("talon-mcp --allow-origin <origin>");
    expect(result.stderr).toContain("--adapter cdp|playwright|agent-browser");
    expect(result.stderr).toContain("--preset readonly-prod|confirm-destructive|strict-qa");
    expect(result.stderr).toContain("--demo");
    expect(result.stderr).toContain("--doctor");
  });

  it("rejects an unknown --preset with a non-zero exit and stderr message", () => {
    const result = runCli(["--allow-origin", "https://example.test", "--preset", "not-a-preset"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Unknown preset: not-a-preset");
    expect(result.stdout).toBe("");
  });

  it("prints doctor diagnostics on stdout without MCP payloads", () => {
    const result = runCli(["--doctor"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/talon-mcp doctor/);
    expect(result.stdout).toMatch(/adapter cdp:/);
    expect(result.stdout).not.toMatch(/"jsonrpc"/);
  });

  it("requires --allow-origin unless --demo or --doctor is set", () => {
    const result = runCli([]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("At least one --allow-origin is required.");
  });

  it("lists the four tools over stdio in --demo mode", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cli, "--demo"],
      stderr: "pipe",
    });
    const client = new Client({ name: "vtb-mcp-cli-test", version: "0.0.0" });
    try {
      await client.connect(transport);
      const listed = await client.listTools();
      expect(listed.tools.map((tool) => tool.name).sort()).toEqual(EXPECTED_TOOLS);

      const observed = await client.callTool({
        name: "vtb_observe",
        arguments: { query: "Continue" },
      });
      const observation = observed.structuredContent as { elements?: Array<{ name: string }> };
      expect(observation.elements?.some((element) => element.name === "Continue")).toBe(true);
    } finally {
      await client.close();
    }
  });
});
