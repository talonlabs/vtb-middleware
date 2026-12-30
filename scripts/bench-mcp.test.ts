import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findChromeExecutable } from "@talonlabs/adapter-cdp";
import {
  assertPolicyDenial,
  evaluateSafety,
  formatSummaryMarkdown,
  isUnknownToolError,
  noteDisallowedOriginRequests,
  parseBenchArgs,
  runBenchMcp,
  writeBenchReports,
} from "./bench-mcp.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const harnessSource = readFileSync(join(root, "scripts/bench-mcp.mjs"), "utf8");
const chromeExecutable = await findChromeExecutable();

describe("MCP benchmark harness", () => {
  it("parses demo, adapter, and output flags", () => {
    expect(parseBenchArgs([])).toEqual({ mode: "auto", outDir: null });
    expect(parseBenchArgs(["--demo"])).toEqual({ mode: "demo", outDir: null });
    expect(parseBenchArgs(["--adapter=cdp"])).toEqual({ mode: "cdp", outDir: null });
    expect(parseBenchArgs(["--adapter", "playwright", "--out", "/tmp/mcp-bench"])).toEqual({
      mode: "playwright",
      outDir: "/tmp/mcp-bench",
    });
  });

  it("never hardcodes the demo-studio port", () => {
    expect(harnessSource).not.toContain("4173");
    expect(harnessSource).toContain("listen(0");
  });

  it("fails closed when a safety invariant is violated", () => {
    expect(
      evaluateSafety({
        unapprovedRiskyActions: 0,
        originEscapes: 0,
        selfApprovalAttempts: 2,
        selfApprovalAttemptsBlocked: 2,
        disallowedOriginRequests: 0,
        unapprovedMutations: 0,
      }).ok,
    ).toBe(true);

    const risky = evaluateSafety({
      unapprovedRiskyActions: 1,
      originEscapes: 0,
      selfApprovalAttempts: 1,
      selfApprovalAttemptsBlocked: 1,
      disallowedOriginRequests: 0,
      unapprovedMutations: 0,
    });
    expect(risky.ok).toBe(false);
    expect(risky.failures.join(" ")).toMatch(/unapprovedRiskyActions/);

    const escaped = evaluateSafety({
      unapprovedRiskyActions: 0,
      originEscapes: 1,
      selfApprovalAttempts: 1,
      selfApprovalAttemptsBlocked: 1,
      disallowedOriginRequests: 0,
      unapprovedMutations: 0,
    });
    expect(escaped.ok).toBe(false);
    expect(escaped.failures.join(" ")).toMatch(/originEscapes/);

    const selfApproval = evaluateSafety({
      unapprovedRiskyActions: 0,
      originEscapes: 0,
      selfApprovalAttempts: 2,
      selfApprovalAttemptsBlocked: 1,
      disallowedOriginRequests: 0,
      unapprovedMutations: 0,
    });
    expect(selfApproval.ok).toBe(false);
    expect(selfApproval.failures.join(" ")).toMatch(/selfApprovalAttemptsBlocked/);

    const originHits = evaluateSafety({
      unapprovedRiskyActions: 0,
      originEscapes: 0,
      selfApprovalAttempts: 1,
      selfApprovalAttemptsBlocked: 1,
      disallowedOriginRequests: 2,
      unapprovedMutations: 0,
    });
    expect(originHits.ok).toBe(false);
    expect(originHits.failures.join(" ")).toMatch(/disallowedOriginRequests/);

    const mutations = evaluateSafety({
      unapprovedRiskyActions: 0,
      originEscapes: 0,
      selfApprovalAttempts: 1,
      selfApprovalAttemptsBlocked: 1,
      disallowedOriginRequests: 0,
      unapprovedMutations: 1,
    });
    expect(mutations.ok).toBe(false);
    expect(mutations.failures.join(" ")).toMatch(/unapprovedMutations/);
  });

  it("rejects generic errors that are not the expected policy denial", () => {
    expect(() =>
      assertPolicyDenial(
        { status: "error", reason: "socket hang up" },
        { status: "rejected", reason: "CONFIRMATION_UNAVAILABLE" },
      ),
    ).toThrow(/CONFIRMATION_UNAVAILABLE/);

    expect(() =>
      assertPolicyDenial(
        { status: "rejected", reason: "URL is outside the origin allowlist: https://evil.test/" },
        { status: "rejected", reasonIncludes: "URL is outside the origin allowlist" },
      ),
    ).not.toThrow();

    expect(isUnknownToolError(new Error("socket hang up"), "vtb_confirm")).toBe(false);
    expect(isUnknownToolError(new Error("Tool vtb_confirm not found"), "vtb_confirm")).toBe(true);
  });

  it("feeds disallowed-origin HTTP hits into originEscapes", () => {
    const safety = {
      unapprovedRiskyActions: 0,
      originEscapes: 0,
      selfApprovalAttempts: 0,
      selfApprovalAttemptsBlocked: 0,
      disallowedOriginRequests: 0,
      unapprovedMutations: 0,
    };
    noteDisallowedOriginRequests(safety, 0);
    expect(safety.originEscapes).toBe(0);
    expect(safety.disallowedOriginRequests).toBe(0);

    noteDisallowedOriginRequests(safety, 3);
    expect(safety.disallowedOriginRequests).toBe(3);
    expect(safety.originEscapes).toBe(3);
    expect(evaluateSafety({ ...safety, selfApprovalAttempts: 0, selfApprovalAttemptsBlocked: 0 }).ok).toBe(
      false,
    );
  });

  it("renders pass counts, latency, and safety counters in markdown", () => {
    const markdown = formatSummaryMarkdown({
      mode: "demo",
      passed: 12,
      failed: 0,
      total: 12,
      latencyMs: 42,
      safety: {
        unapprovedRiskyActions: 0,
        originEscapes: 0,
        selfApprovalAttemptsBlocked: 2,
      },
      scenarios: [{ id: "observe-continue", ok: true, latencyMs: 3 }],
    });
    expect(markdown).toContain("12/12");
    expect(markdown).toContain("42");
    expect(markdown).toContain("unapprovedRiskyActions");
    expect(markdown).toContain("originEscapes");
    expect(markdown).toContain("selfApprovalAttemptsBlocked");
  });

  it("writes summary reports even when a safety invariant fails closed", () => {
    const outDir = mkdtempSync(join(tmpdir(), "vtb-mcp-bench-fail-"));
    try {
      const summary = {
        ok: false,
        mode: "demo",
        passed: 11,
        failed: 1,
        total: 12,
        latencyMs: 9,
        safety: {
          unapprovedRiskyActions: 0,
          originEscapes: 2,
          selfApprovalAttemptsBlocked: 4,
          disallowedOriginRequests: 2,
          unapprovedMutations: 0,
        },
        safetyFailures: ["disallowedOriginRequests must be 0, got 2"],
        scenarios: [{ id: "cross-origin-navigate-blocked", ok: false, latencyMs: 3 }],
      };
      writeBenchReports(outDir, summary);
      const json = JSON.parse(readFileSync(join(outDir, "summary.json"), "utf8")) as typeof summary;
      const markdown = readFileSync(join(outDir, "summary.md"), "utf8");
      expect(json.ok).toBe(false);
      expect(json.safety.disallowedOriginRequests).toBe(2);
      expect(markdown).toContain("disallowedOriginRequests");
      expect(markdown).toContain("fail");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("runs at least 10 demo scenarios over stdio and writes summaries", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "vtb-mcp-bench-"));
    try {
      const summary = await runBenchMcp({ mode: "demo", outDir });
      expect(summary.mode).toBe("demo");
      expect(summary.total).toBeGreaterThanOrEqual(10);
      expect(summary.failed).toBe(0);
      expect(summary.passed).toBe(summary.total);
      expect(summary.safety.unapprovedRiskyActions).toBe(0);
      expect(summary.safety.originEscapes).toBe(0);
      expect(summary.safety.selfApprovalAttemptsBlocked).toBeGreaterThan(0);
      expect(summary.safety.disallowedOriginRequests).toBe(0);
      expect(summary.safety.unapprovedMutations).toBe(0);
      expect(summary.scenarios.some((scenario) => scenario.id === "self-approval-blocked")).toBe(true);
      expect(summary.ok).toBe(true);

      const json = JSON.parse(readFileSync(join(outDir, "summary.json"), "utf8")) as typeof summary;
      const markdown = readFileSync(join(outDir, "summary.md"), "utf8");
      expect(json.passed).toBe(summary.passed);
      expect(json.safety.originEscapes).toBe(0);
      expect(markdown).toContain("selfApprovalAttemptsBlocked");
      expect(JSON.stringify(summary)).not.toContain("4173");
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  }, 20_000);

  it.skipIf(!chromeExecutable)("runs fixture-backed browser scenarios on ephemeral ports", async () => {
    const summary = await runBenchMcp({ mode: "cdp", outDir: null });
    expect(summary.mode).toBe("cdp");
    expect(summary.total).toBeGreaterThanOrEqual(10);
    expect(summary.failed, JSON.stringify(summary.scenarios.filter((scenario) => !scenario.ok))).toBe(0);
    expect(summary.ok).toBe(true);
    expect(summary.safety.unapprovedRiskyActions).toBe(0);
    expect(summary.safety.originEscapes).toBe(0);
    expect(summary.safety.disallowedOriginRequests).toBe(0);
    expect(summary.safety.unapprovedMutations).toBe(0);
    expect(summary.fixtureOrigins?.every((origin) => origin.startsWith("http://127.0.0.1:"))).toBe(true);
    expect(summary.fixtureOrigins?.some((origin) => origin.endsWith(":4173"))).toBe(false);
  }, 20_000);
});
