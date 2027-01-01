import { describe, expect, it } from "vitest";
import { findBrokenMcpNpxCommands, scanRepositoryDocs } from "./check-mcp-npx.mjs";

describe("documented MCP npx commands", () => {
  it("flags package launches that omit -p and the binary name", () => {
    const broken = [
      ["npx", "-y", "@talonlabs/mcp@0.3.0", "--doctor"].join(" "),
      ["npx", "-y", "@talonlabs/mcp", "--demo"].join(" "),
      ['"command": "npx"', `"args": ${JSON.stringify(["-y", "@talonlabs/mcp@0.3.0", "--demo"])}`].join(
        ",\n",
      ),
      ['command = "npx"', `args = ${JSON.stringify(["-y", "@talonlabs/mcp@0.3.0", "--demo"])}`].join("\n"),
    ].join("\n");
    const findings = findBrokenMcpNpxCommands(broken, "fixture.md");
    expect(findings.length).toBeGreaterThanOrEqual(4);
  });

  it("flags bare npx launches of talon-mcp and talon-playwright-export", () => {
    const broken = [
      ["npx", "talon-mcp", "--doctor"].join(" "),
      ["npx", "-y", "talon-mcp", "--demo"].join(" "),
      ["npx", "talon-playwright-export", "--trace-file", "session.jsonl", "--out", "recorded.spec.ts"].join(
        " ",
      ),
    ].join("\n");
    const findings = findBrokenMcpNpxCommands(broken, "fixture.md");
    expect(findings.length).toBeGreaterThanOrEqual(3);
  });

  it("accepts the multi-bin npx form used by the published package", () => {
    const valid = [
      "npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --doctor",
      "npx -y -p @talonlabs/mcp talon-mcp --demo",
      "npx -y -p @talonlabs/mcp@0.3.0 talon-playwright-export --trace-file session.jsonl --out recorded.spec.ts",
      'args: ["-y", "-p", "@talonlabs/mcp@0.3.0", "talon-mcp", "--demo"]',
      'args = ["-y", "-p", "@talonlabs/mcp@0.3.0", "talon-mcp", "--demo"]',
      "npx playwright install chromium",
      "npx tsx examples/mcp-quickstart/index.ts",
    ].join("\n");
    expect(findBrokenMcpNpxCommands(valid, "fixture.md")).toEqual([]);
  });

  it("finds no broken MCP npx commands in the repository", () => {
    expect(scanRepositoryDocs()).toEqual([]);
  });
});
