import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runMcpAgentExample } from "../../examples/mcp-agent/index.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("MCP agent example workflow", () => {
  it("runs the bundled demo without API keys or a private directory", async () => {
    const previous = {
      openai: process.env.OPENAI_API_KEY,
      vtb: process.env.VTB_LLM_API_KEY,
      anthropic: process.env.ANTHROPIC_API_KEY,
    };
    delete process.env.OPENAI_API_KEY;
    delete process.env.VTB_LLM_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    try {
      expect(existsSync(join(root, "examples/mcp-agent/index.ts"))).toBe(true);
      const result = await runMcpAgentExample();
      expect(result.observed).toBe(true);
      expect(result.typed).toBe("executed");
      expect(result.clicked).toBe("executed");
      expect(result.usedPrivateModules).toBe(false);
    } finally {
      if (previous.openai !== undefined) process.env.OPENAI_API_KEY = previous.openai;
      if (previous.vtb !== undefined) process.env.VTB_LLM_API_KEY = previous.vtb;
      if (previous.anthropic !== undefined) process.env.ANTHROPIC_API_KEY = previous.anthropic;
    }
  });

  it("prints doctor diagnostics without writing MCP stdout payloads", () => {
    const cli = join(root, "packages/mcp/src/cli.ts");
    const result = spawnSync("npx", ["tsx", cli, "--doctor"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, OPENAI_API_KEY: "", VTB_LLM_API_KEY: "" },
    });

    expect(result.status).toBe(0);
    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).toMatch(/doctor/i);
    expect(output).toMatch(/node/i);
    expect(output).toMatch(/adapter/i);
    expect(output).toMatch(/browser/i);
    expect(result.stdout).not.toMatch(/"jsonrpc"/);
    expect(result.stdout).not.toMatch(/vtb_observe/);
  });
});
