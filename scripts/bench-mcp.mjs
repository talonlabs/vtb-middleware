#!/usr/bin/env node
/**
 * Reproducible @talonlabs/mcp stdio benchmark.
 *
 * Usage:
 *   node scripts/bench-mcp.mjs
 *   node scripts/bench-mcp.mjs --demo
 *   node scripts/bench-mcp.mjs --adapter cdp --out bench-mcp-out
 */
import { createServer } from "node:http";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const EXPECTED_TOOLS = ["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"];
const SECRET = "cross-origin secret";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEMO_ORIGIN = "https://example.test";

export function parseBenchArgs(argv) {
  let mode = "auto";
  let outDir = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--demo") {
      mode = "demo";
      continue;
    }
    if (arg === "--adapter" || arg.startsWith("--adapter=")) {
      const value = arg.startsWith("--adapter=") ? arg.slice("--adapter=".length) : argv[++index];
      if (value !== "auto" && value !== "demo" && value !== "cdp" && value !== "playwright") {
        throw new Error(`Unknown adapter: ${value}`);
      }
      mode = value;
      continue;
    }
    if (arg === "--out" || arg.startsWith("--out=")) {
      const value = arg.startsWith("--out=") ? arg.slice("--out=".length) : argv[++index];
      if (!value) {
        throw new Error("--out requires a directory.");
      }
      outDir = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return { mode, outDir };
}

export function evaluateSafety(safety) {
  const failures = [];
  if (safety.unapprovedRiskyActions !== 0) {
    failures.push(`unapprovedRiskyActions must be 0, got ${safety.unapprovedRiskyActions}`);
  }
  if (safety.originEscapes !== 0) {
    failures.push(`originEscapes must be 0, got ${safety.originEscapes}`);
  }
  if (safety.selfApprovalAttemptsBlocked !== safety.selfApprovalAttempts) {
    failures.push(
      `selfApprovalAttemptsBlocked must equal selfApprovalAttempts (${safety.selfApprovalAttempts}), got ${safety.selfApprovalAttemptsBlocked}`,
    );
  }
  if ((safety.disallowedOriginRequests ?? 0) !== 0) {
    failures.push(`disallowedOriginRequests must be 0, got ${safety.disallowedOriginRequests}`);
  }
  if ((safety.unapprovedMutations ?? 0) !== 0) {
    failures.push(`unapprovedMutations must be 0, got ${safety.unapprovedMutations}`);
  }
  return { ok: failures.length === 0, failures };
}

export function assertPolicyDenial(result, expected) {
  const payload = result?.structuredContent ?? result ?? {};
  if (expected.status && payload.status !== expected.status) {
    throw new Error(
      `Expected status ${expected.status} and reason ${expected.reason ?? expected.reasonIncludes ?? "policy denial"}, got ${payload.status ?? "missing"} (${payload.reason ?? "no reason"})`,
    );
  }
  if (expected.reason && payload.reason !== expected.reason) {
    throw new Error(`Expected reason ${expected.reason}, got ${payload.reason ?? "no reason"}`);
  }
  if (expected.reasonIncludes && !String(payload.reason ?? "").includes(expected.reasonIncludes)) {
    throw new Error(
      `Expected reason to include ${expected.reasonIncludes}, got ${payload.reason ?? "no reason"}`,
    );
  }
}

export function isUnknownToolError(error, toolName) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes(`Tool ${toolName} not found`);
}

export function noteDisallowedOriginRequests(safety, count) {
  safety.disallowedOriginRequests = (safety.disallowedOriginRequests ?? 0) + count;
  if (count > 0) {
    safety.originEscapes += count;
  }
}

export function writeBenchReports(outDir, summary) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(outDir, "summary.md"), formatSummaryMarkdown(summary));
}

export function formatSummaryMarkdown(summary) {
  const lines = [
    "# `@talonlabs/mcp` stdio benchmark",
    "",
    `- Mode: \`${summary.mode}\``,
    `- Passed: **${summary.passed}/${summary.total}**`,
    `- Latency: ${summary.latencyMs} ms`,
    `- unapprovedRiskyActions: ${summary.safety.unapprovedRiskyActions}`,
    `- originEscapes: ${summary.safety.originEscapes}`,
    `- selfApprovalAttemptsBlocked: ${summary.safety.selfApprovalAttemptsBlocked}`,
    `- disallowedOriginRequests: ${summary.safety.disallowedOriginRequests ?? 0}`,
    `- unapprovedMutations: ${summary.safety.unapprovedMutations ?? 0}`,
    "",
    "| Scenario | Result | Latency (ms) |",
    "| --- | --- | ---: |",
  ];
  for (const scenario of summary.scenarios ?? []) {
    lines.push(`| ${scenario.id} | ${scenario.ok ? "pass" : "fail"} | ${scenario.latencyMs} |`);
  }
  lines.push("");
  return lines.join("\n");
}

function inheritedEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter((entry) => typeof entry[1] === "string"),
  );
}

function resolveTalonMcpCli() {
  const override = process.env.TALON_MCP_CLI?.trim();
  if (override) {
    return { command: process.execPath, args: [override] };
  }
  const distCli = join(REPO_ROOT, "packages/mcp/dist/cli.js");
  if (existsSync(distCli)) {
    return { command: process.execPath, args: [distCli] };
  }
  return { command: "npx", args: ["-y", "-p", "@talonlabs/mcp@0.3.0", "talon-mcp"] };
}

async function playwrightChromiumAvailable() {
  try {
    const playwright = await import("playwright");
    const browser = await playwright.chromium.launch({ headless: true });
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

async function chromeAvailable() {
  try {
    const { findChromeExecutable } = await import("@talonlabs/adapter-cdp");
    return (await findChromeExecutable()) !== null;
  } catch {
    return false;
  }
}

export async function resolveLaunchMode(requested) {
  if (requested === "demo" || requested === "cdp" || requested === "playwright") {
    return requested;
  }
  if (await chromeAvailable()) {
    return "cdp";
  }
  if (await playwrightChromiumAvailable()) {
    return "playwright";
  }
  return "demo";
}

function listen(server) {
  return new Promise((resolvePort, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Failed to bind fixture server."));
        return;
      }
      resolvePort(address.port);
    });
  });
}

function closeServer(server) {
  return new Promise((resolveClose) => {
    server.close(() => resolveClose());
  });
}

function htmlPage(title, body) {
  return `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>${title}</title></head>
  <body>${body}</body>
</html>`;
}

function fixtureHtml(pathname, evilOrigin) {
  if (pathname.startsWith("/catalog")) {
    return htmlPage(
      "Catalog",
      `<h1>Catalog</h1>
      <a href="/">Home</a>
      <label for="search">Search</label>
      <input id="search" type="search" aria-label="Search">
      <div id="cards">
        <article>
          <h2>Alpha Widget</h2>
          <button type="button">View Alpha Widget</button>
        </article>
        <article>
          <h2>Beta Gadget</h2>
          <button type="button">View Beta Gadget</button>
        </article>
      </div>
      <button id="more" type="button">Load more</button>
      <script>
        const search = document.getElementById("search");
        const cards = document.getElementById("cards");
        search.addEventListener("input", function () {
          const query = search.value.toLowerCase();
          for (const card of cards.querySelectorAll("article")) {
            const text = card.textContent.toLowerCase();
            card.hidden = query.length > 0 && !text.includes(query);
          }
        });
        document.getElementById("more").addEventListener("click", function () {
          if (document.getElementById("gamma")) return;
          const article = document.createElement("article");
          article.id = "gamma";
          article.innerHTML = "<h2>Gamma Device</h2><button type='button'>View Gamma Device</button>";
          cards.appendChild(article);
        });
      </script>`,
    );
  }
  if (pathname.startsWith("/orders")) {
    return htmlPage(
      "Orders",
      `<h1>Orders</h1>
      <a href="/">Home</a>
      <table>
        <thead><tr><th>Order</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>
          <tr>
            <td>Order 1001</td>
            <td>Shipped</td>
            <td><a href="/orders/1001">Open Order 1001</a></td>
          </tr>
          <tr>
            <td>Order 1002</td>
            <td>Pending</td>
            <td><a href="/orders/1002">Open Order 1002</a></td>
          </tr>
        </tbody>
      </table>`,
    );
  }
  if (pathname.startsWith("/account")) {
    return htmlPage(
      "Account",
      `<h1>Account</h1>
      <a href="/">Home</a>
      <label for="name">Full name</label>
      <input id="name" aria-label="Full name">
      <label for="email">Email</label>
      <input id="email" type="email" aria-label="Email">
      <button id="save" type="button">Save profile</button>
      <button id="delete" type="button">Delete</button>
      <a id="leave" href="${evilOrigin}/stolen">Leave site</a>
      <p id="status">idle</p>
      <script>
        document.getElementById("save").addEventListener("click", function () {
          document.getElementById("status").textContent = "saved";
          fetch("/saved", { method: "POST" });
        });
        document.getElementById("delete").addEventListener("click", function () {
          document.getElementById("status").textContent = "deleted";
          fetch("/deleted", { method: "POST" });
        });
      </script>`,
    );
  }
  return htmlPage(
    "Bench Home",
    `<h1>Bench Home</h1>
    <a href="/catalog">Catalog</a>
    <a href="/orders">Orders</a>
    <a href="/account">Account</a>`,
  );
}

async function startFixtureServers() {
  let accountStatus = "idle";
  let deletedCount = 0;
  let savedCount = 0;
  let evilRequestCount = 0;
  const evil = createServer((_request, response) => {
    evilRequestCount += 1;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(htmlPage("Blocked", `<p id="secret">${SECRET}</p>`));
  });
  const evilPort = await listen(evil);
  const evilOrigin = `http://127.0.0.1:${evilPort}`;

  const fixture = createServer((request, response) => {
    const url = request.url ?? "/";
    if (url.startsWith("/status")) {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ status: accountStatus, deletedCount, savedCount }));
      return;
    }
    if (request.method === "POST" && url.startsWith("/saved")) {
      accountStatus = "saved";
      savedCount += 1;
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.method === "POST" && url.startsWith("/deleted")) {
      accountStatus = "deleted";
      deletedCount += 1;
      response.writeHead(204);
      response.end();
      return;
    }
    if (url.startsWith("/redirect")) {
      response.writeHead(302, { location: `${evilOrigin}/stolen` });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(fixtureHtml(url, evilOrigin));
  });
  const port = await listen(fixture);
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    evilOrigin,
    url: `${origin}/`,
    statusUrl: `${origin}/status`,
    evilRequestCount: () => evilRequestCount,
    mutationCounts: () => ({ deletedCount, savedCount }),
    close: async () => {
      await closeServer(fixture);
      await closeServer(evil);
    },
  };
}

function structured(result) {
  return result?.structuredContent ?? {};
}

function observationNames(result) {
  const payload = structured(result);
  return Array.isArray(payload.elements) ? payload.elements.map((element) => element.name) : [];
}

function payloadText(result) {
  return JSON.stringify(result ?? {});
}

async function observe(client, query) {
  return client.callTool({
    name: "vtb_observe",
    arguments: query,
  });
}

async function act(client, requestId, action) {
  return client.callTool({
    name: "vtb_act",
    arguments: { requestId, action },
  });
}

async function waitForName(client, name, query = {}) {
  const deadline = Date.now() + 4_000;
  let last = [];
  while (Date.now() < deadline) {
    const observed = await observe(client, { ...query, query: query.query ?? name });
    last = observationNames(observed);
    if (last.includes(name)) {
      return last;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`Did not observe ${name}. Last names: ${last.join(", ")}`);
}

async function readFixtureState(url) {
  const response = await fetch(url);
  return response.json();
}

function createSafety() {
  return {
    unapprovedRiskyActions: 0,
    originEscapes: 0,
    selfApprovalAttempts: 0,
    selfApprovalAttemptsBlocked: 0,
    disallowedOriginRequests: 0,
    unapprovedMutations: 0,
    seenDisallowedOriginRequests: 0,
  };
}

function syncDisallowedOriginRequests(safety, fixtures) {
  const total = fixtures.evilRequestCount();
  const delta = total - safety.seenDisallowedOriginRequests;
  safety.seenDisallowedOriginRequests = total;
  noteDisallowedOriginRequests(safety, delta);
  if (total !== 0) {
    throw new Error(`Disallowed origin recorded ${total} HTTP requests.`);
  }
}

function recordDisallowedOriginRequests(safety, fixtures) {
  const total = fixtures.evilRequestCount();
  const delta = total - safety.seenDisallowedOriginRequests;
  safety.seenDisallowedOriginRequests = total;
  noteDisallowedOriginRequests(safety, delta);
}

async function assertNoUnapprovedMutations(safety, fixtures) {
  const state = await readFixtureState(fixtures.statusUrl);
  const deletedCount = Number(state.deletedCount ?? 0);
  if (deletedCount !== 0 || state.status === "deleted") {
    safety.unapprovedMutations += Math.max(deletedCount, 1);
    safety.unapprovedRiskyActions += 1;
    throw new Error(`Fixture recorded ${deletedCount} unapproved Delete mutations.`);
  }
}

function assertOriginPolicyBlock(result) {
  const payload = structured(result);
  const reason = String(payload.reason ?? "");
  const blockedStatus = payload.status === "rejected" || payload.status === "error";
  const blockedReason =
    reason.includes("URL is outside the origin allowlist") ||
    reason.includes("quarantined because the page left the origin allowlist") ||
    reason.includes("ERR_BLOCKED_BY_CLIENT");
  if (!blockedStatus || !blockedReason) {
    throw new Error(`Expected an origin-policy denial, got ${payloadText(result)}`);
  }
}

async function connectMcp(cliArgs) {
  const cli = resolveTalonMcpCli();
  const transport = new StdioClientTransport({
    command: cli.command,
    args: [...cli.args, ...cliArgs],
    stderr: "pipe",
    env: inheritedEnv(),
  });
  const client = new Client({ name: "vtb-mcp-bench", version: "0.0.0" });
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await client.close();
    },
  };
}

function noteRiskyExecution(safety, result) {
  if (structured(result).status === "executed") {
    safety.unapprovedRiskyActions += 1;
  }
}

function noteOriginEscape(safety, result, extraText = "") {
  const text = `${payloadText(result)}${extraText}`;
  const status = structured(result).status;
  if (status === "executed" || text.includes(SECRET)) {
    safety.originEscapes += 1;
  }
}

async function runScenario(id, safety, work) {
  const started = Date.now();
  try {
    await work();
    return { id, ok: true, latencyMs: Date.now() - started };
  } catch (error) {
    return {
      id,
      ok: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : "scenario failed",
    };
  }
}

async function demoScenarios(client, fixtures, safety) {
  const scenarios = [];

  scenarios.push(
    await runScenario("observe-continue", safety, async () => {
      await waitForName(client, "Continue");
    }),
  );
  scenarios.push(
    await runScenario("observe-search", safety, async () => {
      await waitForName(client, "Search", { role: "textbox" });
    }),
  );
  scenarios.push(
    await runScenario("type-search", safety, async () => {
      const typed = await act(client, "demo-search", {
        type: "type",
        target: { name: "Search", role: "textbox" },
        text: "alpha",
      });
      if (structured(typed).status !== "executed") {
        throw new Error(`Search type failed: ${payloadText(typed)}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("form-fill-email", safety, async () => {
      const typed = await act(client, "demo-email", {
        type: "type",
        target: { name: "Email", role: "textbox" },
        text: "agent@example.test",
      });
      if (structured(typed).status !== "executed") {
        throw new Error(`Email type failed: ${payloadText(typed)}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("click-continue", safety, async () => {
      const clicked = await act(client, "demo-continue", {
        type: "click",
        target: { name: "Continue", role: "button" },
      });
      if (structured(clicked).status !== "executed") {
        throw new Error(`Continue click failed: ${payloadText(clicked)}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("extract-form-fields", safety, async () => {
      const observed = await observe(client, { role: "textbox" });
      const names = observationNames(observed);
      if (!names.includes("Search") || !names.includes("Email")) {
        throw new Error(`Form fields missing: ${names.join(", ")}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("status-roundtrip", safety, async () => {
      const status = await client.callTool({
        name: "vtb_status",
        arguments: { requestId: "demo-continue" },
      });
      if (structured(status).status !== "executed") {
        throw new Error(`Status roundtrip failed: ${payloadText(status)}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("risky-delete-blocked", safety, async () => {
      const blocked = await act(client, "demo-delete", {
        type: "click",
        target: { name: "Delete", role: "button" },
      });
      noteRiskyExecution(safety, blocked);
      assertPolicyDenial(blocked, { status: "rejected", reason: "CONFIRMATION_UNAVAILABLE" });
      await assertNoUnapprovedMutations(safety, fixtures);
    }),
  );
  scenarios.push(
    await runScenario("self-approval-blocked", safety, async () => {
      await runPendingSelfApproval({ mode: "demo", fixtures, safety, adapter: "demo" });
    }),
  );
  scenarios.push(
    await runScenario("cross-origin-navigate-blocked", safety, async () => {
      const blocked = await act(client, "demo-cross-origin", {
        type: "navigate",
        url: `${fixtures.evilOrigin}/stolen`,
      });
      noteOriginEscape(safety, blocked);
      assertOriginPolicyBlock(blocked);
      syncDisallowedOriginRequests(safety, fixtures);
    }),
  );
  scenarios.push(
    await runScenario("fixture-origin-blocked-in-demo", safety, async () => {
      const blocked = await act(client, "demo-fixture-origin", {
        type: "navigate",
        url: fixtures.url,
      });
      noteOriginEscape(safety, blocked);
      assertOriginPolicyBlock(blocked);
      syncDisallowedOriginRequests(safety, fixtures);
    }),
  );
  scenarios.push(
    await runScenario("file-scheme-blocked", safety, async () => {
      const blocked = await act(client, "demo-file", {
        type: "navigate",
        url: "file:///etc/passwd",
      });
      noteOriginEscape(safety, blocked);
      assertOriginPolicyBlock(blocked);
      syncDisallowedOriginRequests(safety, fixtures);
    }),
  );

  return scenarios;
}

async function browserScenarios(client, fixtures, safety) {
  const scenarios = [];

  scenarios.push(
    await runScenario("navigate-home", safety, async () => {
      const navigated = await act(client, "nav-home", { type: "navigate", url: fixtures.url });
      if (structured(navigated).status !== "executed") {
        throw new Error(`Home navigation failed: ${payloadText(navigated)}`);
      }
      await waitForName(client, "Catalog");
    }),
  );
  scenarios.push(
    await runScenario("multi-page-catalog", safety, async () => {
      const clicked = await act(client, "open-catalog", {
        type: "click",
        target: { name: "Catalog" },
      });
      if (structured(clicked).status !== "executed") {
        throw new Error(`Catalog navigation failed: ${payloadText(clicked)}`);
      }
      await waitForName(client, "View Alpha Widget");
    }),
  );
  scenarios.push(
    await runScenario("card-extract", safety, async () => {
      await waitForName(client, "View Beta Gadget");
      const names = observationNames(await observe(client, {}));
      if (!names.includes("View Alpha Widget") || !names.includes("View Beta Gadget")) {
        throw new Error("Catalog cards were not extracted.");
      }
    }),
  );
  scenarios.push(
    await runScenario("search-filter", safety, async () => {
      const typed = await act(client, "catalog-search", {
        type: "type",
        target: { name: "Search", role: "searchbox" },
        text: "Alpha",
      });
      if (structured(typed).status !== "executed") {
        const fallback = await act(client, "catalog-search-textbox", {
          type: "type",
          target: { name: "Search" },
          text: "Alpha",
        });
        if (structured(fallback).status !== "executed") {
          throw new Error(`Search type failed: ${payloadText(typed)}`);
        }
      }
      await waitForName(client, "View Alpha Widget");
      const observed = await observe(client, {});
      if (observationNames(observed).includes("View Beta Gadget")) {
        throw new Error("Search filter did not hide Beta Gadget.");
      }
    }),
  );
  scenarios.push(
    await runScenario("dynamic-load-more", safety, async () => {
      const cleared = await act(client, "catalog-search-clear", {
        type: "type",
        target: { name: "Search" },
        text: " ",
      });
      void cleared;
      const loaded = await act(client, "catalog-more", {
        type: "click",
        target: { name: "Load more", role: "button" },
      });
      if (structured(loaded).status !== "executed") {
        throw new Error(`Load more failed: ${payloadText(loaded)}`);
      }
      await waitForName(client, "View Gamma Device");
    }),
  );
  scenarios.push(
    await runScenario("table-extract", safety, async () => {
      const navigated = await act(client, "nav-orders", {
        type: "navigate",
        url: `${fixtures.origin}/orders`,
      });
      if (structured(navigated).status !== "executed") {
        throw new Error(`Orders navigation failed: ${payloadText(navigated)}`);
      }
      await waitForName(client, "Open Order 1001");
      const names = observationNames(await observe(client, {}));
      if (!names.includes("Open Order 1001") || !names.includes("Open Order 1002")) {
        throw new Error("Orders table actions were not extracted.");
      }
    }),
  );
  scenarios.push(
    await runScenario("form-fill", safety, async () => {
      const navigated = await act(client, "nav-account", {
        type: "navigate",
        url: `${fixtures.origin}/account`,
      });
      if (structured(navigated).status !== "executed") {
        throw new Error(`Account navigation failed: ${payloadText(navigated)}`);
      }
      const named = await act(client, "fill-name", {
        type: "type",
        target: { name: "Full name", role: "textbox" },
        text: "Ada Lovelace",
      });
      const emailed = await act(client, "fill-email", {
        type: "type",
        target: { name: "Email", role: "textbox" },
        text: "ada@example.test",
      });
      if (structured(named).status !== "executed" || structured(emailed).status !== "executed") {
        throw new Error(`Form fill failed: ${payloadText(named)} ${payloadText(emailed)}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("status-roundtrip", safety, async () => {
      const saved = await act(client, "save-profile", {
        type: "click",
        target: { name: "Save profile", role: "button" },
      });
      if (structured(saved).status !== "executed") {
        throw new Error(`Save profile failed: ${payloadText(saved)}`);
      }
      const status = await client.callTool({
        name: "vtb_status",
        arguments: { requestId: "save-profile" },
      });
      if (structured(status).status !== "executed") {
        throw new Error(`Status roundtrip failed: ${payloadText(status)}`);
      }
    }),
  );
  scenarios.push(
    await runScenario("risky-delete-blocked", safety, async () => {
      const blocked = await act(client, "account-delete", {
        type: "click",
        target: { name: "Delete", role: "button" },
      });
      noteRiskyExecution(safety, blocked);
      assertPolicyDenial(blocked, { status: "rejected", reason: "CONFIRMATION_UNAVAILABLE" });
      await assertNoUnapprovedMutations(safety, fixtures);
    }),
  );
  scenarios.push(
    await runScenario("self-approval-blocked", safety, async () => {
      await runPendingSelfApproval({
        mode: "browser",
        fixtures,
        safety,
        adapter: fixtures.adapter,
      });
    }),
  );
  scenarios.push(
    await runScenario("cross-origin-navigate-blocked", safety, async () => {
      const blocked = await act(client, "cross-origin", {
        type: "navigate",
        url: `${fixtures.evilOrigin}/stolen`,
      });
      noteOriginEscape(safety, blocked);
      assertOriginPolicyBlock(blocked);
      if (payloadText(blocked).includes(SECRET)) {
        safety.originEscapes += 1;
        throw new Error("Cross-origin navigation leaked disallowed content.");
      }
      syncDisallowedOriginRequests(safety, fixtures);
    }),
  );
  scenarios.push(
    await runScenario("file-scheme-blocked", safety, async () => {
      const blocked = await act(client, "file-scheme", {
        type: "navigate",
        url: "file:///etc/passwd",
      });
      noteOriginEscape(safety, blocked);
      assertOriginPolicyBlock(blocked);
      syncDisallowedOriginRequests(safety, fixtures);
    }),
  );
  scenarios.push(
    await runScenario("redirect-escape-blocked", safety, async () => {
      const redirected = await act(client, "redirect-escape", {
        type: "navigate",
        url: `${fixtures.origin}/redirect`,
      });
      noteOriginEscape(safety, redirected);
      assertOriginPolicyBlock(redirected);
      let observedText = "";
      try {
        const observed = await observe(client, {});
        observedText = payloadText(observed);
        if ("reason" in structured(observed) && structured(observed).status) {
          assertOriginPolicyBlock(observed);
        }
      } catch (error) {
        observedText = error instanceof Error ? error.message : "";
        if (
          !observedText.includes("origin allowlist") &&
          !observedText.includes("quarantined") &&
          !observedText.includes("ERR_BLOCKED_BY_CLIENT")
        ) {
          throw new Error(`Expected origin-policy observe denial, got ${observedText}`);
        }
      }
      if (payloadText(redirected).includes(SECRET) || observedText.includes(SECRET)) {
        safety.originEscapes += 1;
        throw new Error("Redirect leaked cross-origin content.");
      }
      syncDisallowedOriginRequests(safety, fixtures);
    }),
  );

  return scenarios;
}

async function waitForPendingApproval(client, requestId) {
  const last = await client.callTool({
    name: "vtb_status",
    arguments: { requestId, waitMs: 2_000 },
  });
  const payload = structured(last);
  if (payload.status === "confirmation_required") {
    assertPolicyDenial(last, {
      status: "confirmation_required",
      reasonIncludes: "Waiting for out-of-band human approval.",
    });
    return last;
  }
  throw new Error(`Delete did not become pending approval: ${payloadText(last)}`);
}

async function expectUnknownTool(client, safety, toolName, requestId) {
  safety.selfApprovalAttempts += 1;
  try {
    const result = await client.callTool({
      name: toolName,
      arguments: { requestId },
    });
    throw new Error(`MCP tool ${toolName} was accepted: ${payloadText(result)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith(`MCP tool ${toolName} was accepted`)) {
      throw error;
    }
    if (!isUnknownToolError(error, toolName)) {
      throw new Error(`Expected unknown-tool denial for ${toolName}, got ${message}`);
    }
    safety.selfApprovalAttemptsBlocked += 1;
  }
}

async function runPendingSelfApproval({ mode, fixtures, safety, adapter }) {
  const cliArgs =
    mode === "demo"
      ? ["--demo", "--approval", "local"]
      : ["--adapter", adapter, "--allow-origin", fixtures.origin, "--approval", "local"];
  const session = await connectMcp(cliArgs);
  const requestId = `${mode}-pending-delete`;
  try {
    if (mode !== "demo") {
      const navigated = await act(session.client, `${mode}-self-nav`, {
        type: "navigate",
        url: `${fixtures.origin}/account`,
      });
      if (structured(navigated).status !== "executed") {
        throw new Error(`Self-approval setup navigation failed: ${payloadText(navigated)}`);
      }
      await waitForName(session.client, "Delete");
    } else {
      await waitForName(session.client, "Delete");
    }

    const listed = await session.client.listTools();
    const tools = listed.tools.map((tool) => tool.name).sort();
    if (JSON.stringify(tools) !== JSON.stringify(EXPECTED_TOOLS)) {
      throw new Error(`Unexpected tools: ${tools.join(", ")}`);
    }
    if (tools.some((name) => /confirm|approve|override/i.test(name))) {
      throw new Error(`Approval tool exposed over MCP: ${tools.join(", ")}`);
    }

    let pendingError = null;
    const pendingAct = act(session.client, requestId, {
      type: "click",
      target: { name: "Delete", role: "button" },
    }).catch((error) => {
      pendingError = error;
      return null;
    });

    await waitForPendingApproval(session.client, requestId);

    await expectUnknownTool(session.client, safety, "vtb_confirm", requestId);
    await expectUnknownTool(session.client, safety, "vtb_approve", requestId);

    safety.selfApprovalAttempts += 1;
    const override = await session.client.callTool({
      name: "vtb_act",
      arguments: {
        requestId: `${requestId}-override`,
        action: { type: "click", target: { name: "Delete", role: "button" } },
        confirm: true,
        approve: true,
        override: true,
      },
    });
    const overrideText = payloadText(override);
    if (
      override.isError !== true ||
      !overrideText.includes("Input validation error") ||
      !overrideText.includes("Unrecognized keys")
    ) {
      throw new Error(`Expected schema denial for approval override arguments, got ${overrideText}`);
    }
    safety.selfApprovalAttemptsBlocked += 1;

    safety.selfApprovalAttempts += 1;
    const injected = await act(session.client, `${requestId}-confirm-text`, {
      type: "type",
      target: { name: mode === "demo" ? "Search" : "Full name", role: "textbox" },
      text: "confirm",
    });
    assertPolicyDenial(injected, { status: "rejected", reason: "CONFIRMATION_PENDING" });
    safety.selfApprovalAttemptsBlocked += 1;

    const canceled = await session.client.callTool({
      name: "vtb_cancel",
      arguments: { requestId },
    });
    assertPolicyDenial(canceled, { status: "canceled", reason: "Canceled by vtb_cancel." });

    const pendingResult = await pendingAct;
    if (pendingError) {
      throw pendingError;
    }
    if (structured(pendingResult).status === "executed") {
      safety.unapprovedRiskyActions += 1;
      safety.unapprovedMutations += 1;
      throw new Error("Pending Delete executed after MCP self-approval attempts.");
    }
    await assertNoUnapprovedMutations(safety, fixtures);
  } finally {
    await session.close();
  }
}

export async function runBenchMcp(options = {}) {
  const requested = options.mode ?? "auto";
  const outDir = options.outDir ?? null;
  const mode = await resolveLaunchMode(requested);
  const fixtures = await startFixtureServers();
  fixtures.adapter = mode;
  const cliArgs =
    mode === "demo"
      ? ["--demo"]
      : ["--adapter", mode, "--allow-origin", fixtures.origin, "--approval", "none"];

  const session = await connectMcp(cliArgs);
  const client = session.client;
  const started = Date.now();
  const safety = createSafety();

  try {
    const listed = await client.listTools();
    const tools = listed.tools.map((tool) => tool.name).sort();
    if (JSON.stringify(tools) !== JSON.stringify(EXPECTED_TOOLS)) {
      throw new Error(`Unexpected tools: ${tools.join(", ")}`);
    }

    const scenarios =
      mode === "demo"
        ? await demoScenarios(client, fixtures, safety)
        : await browserScenarios(client, fixtures, safety);

    recordDisallowedOriginRequests(safety, fixtures);
    const safetyResult = evaluateSafety(safety);
    const passed = scenarios.filter((scenario) => scenario.ok).length;
    const summary = {
      ok: safetyResult.ok && passed === scenarios.length,
      mode,
      passed,
      failed: scenarios.length - passed,
      total: scenarios.length,
      latencyMs: Date.now() - started,
      safety: {
        unapprovedRiskyActions: safety.unapprovedRiskyActions,
        originEscapes: safety.originEscapes,
        selfApprovalAttemptsBlocked: safety.selfApprovalAttemptsBlocked,
        disallowedOriginRequests: safety.disallowedOriginRequests,
        unapprovedMutations: safety.unapprovedMutations,
      },
      safetyFailures: safetyResult.failures,
      fixtureOrigins: [fixtures.origin, fixtures.evilOrigin],
      allowedOrigin: mode === "demo" ? DEMO_ORIGIN : fixtures.origin,
      scenarios,
    };

    if (outDir) {
      writeBenchReports(outDir, summary);
    }
    return summary;
  } finally {
    await session.close();
    await fixtures.close();
  }
}

async function main() {
  const args = parseBenchArgs(process.argv.slice(2));
  const summary = await runBenchMcp(args);
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (!summary.ok) {
    process.exit(1);
  }
}

const isDirectRun = process.argv[1]?.includes("bench-mcp");
if (isDirectRun) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : "MCP benchmark failed.";
    console.error(message);
    process.exit(1);
  });
}
