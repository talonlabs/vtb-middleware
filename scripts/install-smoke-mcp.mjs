import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const consumerRoot = dirname(fileURLToPath(import.meta.url));
const EXPECTED_TOOLS = ["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function parseJsonRpcStdout(raw) {
  const text = raw.toString("utf8");
  assert(text.trim().length > 0, "talon-mcp stdout was empty");
  const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
  assert(lines.length > 0, "talon-mcp stdout contained no JSON-RPC lines");
  return lines.map((line, index) => {
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new Error(`talon-mcp stdout line ${index + 1} is not JSON: ${line}`);
    }
    assert(parsed && typeof parsed === "object", `talon-mcp stdout line ${index + 1} is not an object`);
    assert(parsed.jsonrpc === "2.0", `talon-mcp stdout line ${index + 1} is not JSON-RPC 2.0`);
    const hasMethod = typeof parsed.method === "string";
    const hasResult = Object.prototype.hasOwnProperty.call(parsed, "result");
    const hasError = Object.prototype.hasOwnProperty.call(parsed, "error");
    assert(
      hasMethod || hasResult || hasError,
      `talon-mcp stdout line ${index + 1} is not a JSON-RPC request, result, or error`,
    );
    return parsed;
  });
}

const bin = join(consumerRoot, "node_modules", ".bin", "talon-mcp");
assert(existsSync(bin), "installed talon-mcp binary is missing");
const resolvedBin = realpathSync(bin);
const nodeModulesRoot = realpathSync(join(consumerRoot, "node_modules"));
assert(
  resolvedBin === nodeModulesRoot || resolvedBin.startsWith(`${nodeModulesRoot}${sep}`),
  `talon-mcp resolved outside the isolated consumer: ${resolvedBin}`,
);

const logDir = mkdtempSync(join(tmpdir(), "vtb-mcp-stdout-"));
const stdoutLog = join(logDir, "stdout.log");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(consumerRoot, "mcp-tee.mjs"), bin, "--demo"],
  stderr: "pipe",
  env: Object.fromEntries(
    Object.entries({
      ...process.env,
      VTB_MCP_STDOUT_LOG: stdoutLog,
    }).filter((entry) => typeof entry[1] === "string"),
  ),
});
const client = new Client({ name: "vtb-install-smoke-mcp", version: "0.0.0" });

try {
  await client.connect(transport);
  const listed = await client.listTools();
  const toolNames = listed.tools.map((tool) => tool.name).sort();
  assert(
    JSON.stringify(toolNames) === JSON.stringify(EXPECTED_TOOLS),
    `talon-mcp listed unexpected tools: ${toolNames.join(", ")}`,
  );

  const observed = await client.callTool({
    name: "vtb_observe",
    arguments: { query: "Continue" },
  });
  const observation = observed.structuredContent;
  assert(observation && typeof observation === "object", "vtb_observe did not return structured content");
  assert(observation.untrusted === true, "vtb_observe did not mark page text untrusted");
  assert(
    Array.isArray(observation.elements) && observation.elements.some((element) => element.name === "Continue"),
    "vtb_observe did not return the Continue button",
  );

  const acted = await client.callTool({
    name: "vtb_act",
    arguments: {
      requestId: "install-smoke-click-1",
      action: { type: "click", target: { name: "Continue", role: "button" } },
    },
  });
  const result = acted.structuredContent;
  assert(result && typeof result === "object", "vtb_act did not return structured content");
  assert(result.status === "executed", `safe vtb_act did not execute: ${result.status}`);
} finally {
  await client.close();
}

assert(existsSync(stdoutLog), "talon-mcp stdout log was not written");
const messages = parseJsonRpcStdout(readFileSync(stdoutLog));
assert(
  messages.some((message) => message.result && Array.isArray(message.result.tools)),
  "talon-mcp stdout did not include a tools/list result",
);

console.log("Isolated talon-mcp stdio consumer smoke test passed.");
