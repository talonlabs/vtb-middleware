import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { exportPlaywrightSpec, runPlaywrightExportCli } from "../src/playwright-export.ts";
import { readTraceFile } from "../src/trace.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN, MCP_TEST_PAGE } from "./helpers.ts";

const ZH_GIVEN_LOGIN = "\u5047\u5982\u7528\u6237\u6253\u5f00\u767b\u5f55\u9875";
const ZH_WHEN_CLICK_LOGIN = "\u5f53\u7528\u6237\u70b9\u51fb\u767b\u5f55\u6309\u94ae";
const ZH_THEN_SEE_HOME = "\u90a3\u4e48\u7528\u6237\u770b\u5230\u9996\u9875";
const MIXED_WHEN_TYPE_EMAIL = "\u5f53\u7528\u6237\u5728 Email \u6846\u91cc\u8f93\u5165 hello";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const tscBin = join(repoRoot, "node_modules", ".bin", "tsc");

const PLAYWRIGHT_STUB = `export interface Locator {
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  selectOption(value: string): Promise<string[]>;
  hover(): Promise<void>;
  scrollIntoViewIfNeeded(): Promise<void>;
}

export interface Page {
  goto(url: string): Promise<unknown>;
  getByRole(role: string, options?: { name?: string }): Locator;
  getByLabel(text: string): Locator;
  getByText(text: string): Locator;
  mouse: { wheel(deltaX: number, deltaY: number): Promise<void> };
  screenshot(options?: { fullPage?: boolean }): Promise<unknown>;
}

export declare const test: {
  (name: string, fn: (args: { page: Page }) => Promise<void> | void): void;
};

export declare const expect: unknown;
`;

function typecheckGeneratedSpec(source: string): { status: number | null; output: string } {
  const dir = mkdtempSync(join(tmpdir(), "vtb-pw-spec-"));
  const stubDir = join(dir, "node_modules", "@playwright", "test");
  mkdirSync(stubDir, { recursive: true });
  writeFileSync(join(dir, "recorded.spec.ts"), source, "utf8");
  writeFileSync(join(stubDir, "index.d.ts"), PLAYWRIGHT_STUB, "utf8");
  writeFileSync(
    join(stubDir, "package.json"),
    `${JSON.stringify({ name: "@playwright/test", types: "index.d.ts" })}\n`,
    "utf8",
  );
  writeFileSync(
    join(dir, "tsconfig.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          types: ["node"],
          typeRoots: [join(repoRoot, "node_modules", "@types")],
        },
        include: ["recorded.spec.ts"],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  const result = spawnSync(tscBin, ["-p", dir, "--pretty", "false"], {
    encoding: "utf8",
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

describe("Playwright spec exporter", () => {
  it("exports a multi-step bilingual BDD trace with spoken step comments", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "step",
        step: `Given ${ZH_GIVEN_LOGIN}`,
        action: "navigate",
        url: "https://example.test/login",
        status: "executed",
      },
      {
        type: "step",
        step: "When the user types hello into Email",
        utterance: MIXED_WHEN_TYPE_EMAIL,
        action: "type",
        target: { role: "textbox", name: "Email", label: "Email" },
        value: "hello",
        status: "executed",
      },
      {
        type: "step",
        step: ZH_WHEN_CLICK_LOGIN,
        utterance: ZH_WHEN_CLICK_LOGIN,
        action: "click",
        target: { role: "button", name: "Login" },
        status: "executed",
      },
      {
        type: "step",
        step: `Then ${ZH_THEN_SEE_HOME}`,
        action: "observe",
        url: "https://example.test/home",
        status: "executed",
      },
    ]);

    expect(spec).toContain('import { expect, test } from "@playwright/test";');
    expect(spec).toContain(`// Given ${ZH_GIVEN_LOGIN}`);
    expect(spec).toContain("// When the user types hello into Email");
    expect(spec).toContain(`// ${ZH_WHEN_CLICK_LOGIN}`);
    expect(spec).toContain(`// Then ${ZH_THEN_SEE_HOME}`);
    expect(spec).toContain('await page.goto("https://example.test/login");');
    expect(spec).toContain('await page.getByLabel("Email").fill("hello");');
    expect(spec).toContain('await page.getByRole("button", { name: "Login" }).click();');
    expect(spec.indexOf(`// Given ${ZH_GIVEN_LOGIN}`)).toBeLessThan(
      spec.indexOf('await page.goto("https://example.test/login");'),
    );
    expect(spec).not.toMatch(/password|secret|token|api[_-]?key/i);

    const checked = typecheckGeneratedSpec(spec);
    expect(checked.status, checked.output).toBe(0);
  }, 20_000);

  it("maps click, fill, and navigate MCP trace actions to Playwright calls", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "observe",
        url: "https://example.test/app",
        title: "Fixture",
      },
      {
        type: "act",
        action: "navigate",
        url: "https://example.test/next",
        status: "executed",
      },
      {
        type: "act",
        action: "type",
        target: { role: "textbox", name: "Search" },
        status: "executed",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        status: "executed",
      },
      {
        type: "act",
        action: "click",
        target: { name: "Docs" },
        status: "executed",
      },
    ]);

    expect(spec).toContain('await page.goto("https://example.test/app");');
    expect(spec).toContain('await page.goto("https://example.test/next");');
    expect(spec).toContain('await page.getByLabel("Search").fill(process.env.VTB_TYPE_VALUE ?? "");');
    expect(spec).toContain('await page.getByRole("button", { name: "Continue" }).click();');
    expect(spec).toContain('await page.getByText("Docs").click();');
    expect(spec).toContain("// observe https://example.test/app");
    expect(spec).not.toContain("typed-secret-value");
  });

  it("skips rejected, canceled, and unexecuted actions by default", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        status: "executed",
        utterance: "click Continue",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Delete" },
        status: "rejected",
        reason: "HIGH_RISK_CONFIRMATION_REQUIRED",
        utterance: "click Delete",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Cancel order" },
        status: "canceled",
        utterance: "click Cancel order",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Pay" },
        status: "confirmation_required",
        utterance: "click Pay",
      },
    ]);

    expect(spec).toContain('await page.getByRole("button", { name: "Continue" }).click();');
    expect(spec).not.toContain('name: "Delete"');
    expect(spec).not.toContain("Cancel order");
    expect(spec).not.toContain('name: "Pay"');
    expect(spec).not.toContain("click Delete");
  });

  it("emits skipped actions as comments when includeSkipped is set", () => {
    const spec = exportPlaywrightSpec(
      [
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Delete" },
          status: "rejected",
          reason: "LOW_CONFIDENCE",
          utterance: "click Delete",
        },
        {
          type: "act",
          action: "navigate",
          url: "https://example.test/secret",
          status: "canceled",
          utterance: "open secret page",
        },
      ],
      { includeSkipped: true },
    );

    expect(spec).toContain("// skipped rejected: click Delete");
    expect(spec).toContain("// skipped canceled: open secret page");
    expect(spec).not.toContain(".click();");
    expect(spec).not.toContain("page.goto");
  });

  it("escapes special characters in comments, names, URLs, and fill values", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "step",
        step: 'When the user clicks "Save" \\ draft\nand continues',
        action: "click",
        target: { role: "button", name: 'Save "draft" \\ copy' },
        status: "executed",
      },
      {
        type: "step",
        step: "When the user types a quoted value",
        action: "type",
        target: { label: "Notes" },
        value: 'say "hello"\nworld\\path',
        status: "executed",
      },
      {
        type: "step",
        step: "Given the user opens a query URL",
        action: "navigate",
        url: "https://example.test/search?q=a b&x=1",
        status: "executed",
      },
    ]);

    expect(spec).toContain('await page.getByRole("button", { name: "Save \\"draft\\" \\\\ copy" }).click();');
    expect(spec).toContain('await page.getByLabel("Notes").fill("say \\"hello\\"\\nworld\\\\path");');
    expect(spec).toContain('await page.goto("https://example.test/search?q=a b&x=1");');
    expect(spec).toContain('// When the user clicks "Save" \\ draft and continues');
    expect(spec).not.toContain("\nand continues");

    const checked = typecheckGeneratedSpec(spec);
    expect(checked.status, checked.output).toBe(0);
  }, 20_000);

  it("redacts secret fill values and never writes them into the spec", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "act",
        action: "type",
        target: { role: "textbox", name: "Password" },
        value: "password=super-secret",
        status: "executed",
      },
      {
        type: "act",
        action: "type",
        target: { role: "textbox", name: "Token" },
        text: "sk-testsecret99",
        status: "executed",
      },
    ]);

    expect(spec).not.toContain("super-secret");
    expect(spec).not.toContain("sk-testsecret99");
    expect(spec).toContain("process.env.VTB_TYPE_VALUE");
  });

  it("produces deterministic output for the same trace", () => {
    const events = [
      {
        type: "act" as const,
        action: "click",
        target: { role: "button", name: "Continue" },
        status: "executed",
      },
    ];
    expect(exportPlaywrightSpec(events, { testName: "checkout flow" })).toBe(
      exportPlaywrightSpec(events, { testName: "checkout flow" }),
    );
    expect(exportPlaywrightSpec(events, { testName: "checkout flow" })).toContain(
      'test("checkout flow"',
    );
  });

  it("exports a recorded MCP JSONL trace into a type-clean spec", async () => {
    const dir = mkdtempSync(join(tmpdir(), "vtb-pw-trace-"));
    const traceFile = join(dir, "session.jsonl");
    const session = new VtbMcpSession({
      adapter: new MockBrowserAdapter({ page: MCP_TEST_PAGE }),
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
      traceFile,
    });

    await session.observe({});
    await session.act({
      requestId: "type-1",
      action: { type: "type", target: { name: "Email" }, text: "hello@example.test" },
    });
    await session.act({
      requestId: "click-1",
      action: { type: "click", target: { name: "Continue" } },
    });
    await session.act({
      requestId: "delete-1",
      action: { type: "click", target: { name: "Delete" } },
    });
    await session.close();

    const spec = exportPlaywrightSpec(readTraceFile(traceFile), { includeSkipped: true });
    expect(spec).toContain("page.goto");
    expect(spec).toContain("getByLabel");
    expect(spec).toContain(".fill(");
    expect(spec).toContain(".click();");
    expect(spec).toContain("skipped");
    expect(spec).not.toContain("hello@example.test");

    const checked = typecheckGeneratedSpec(spec);
    expect(checked.status, checked.output).toBe(0);
  }, 20_000);

  it("redacts password fills when the secret label comes from observed or intent target", () => {
    const observedSpec = exportPlaywrightSpec([
      {
        type: "act",
        action: "type",
        observed: { role: "textbox", label: "Password" },
        value: "Hunter2!998877",
        status: "executed",
      },
    ]);
    const intentSpec = exportPlaywrightSpec([
      {
        type: "act",
        action: "type",
        intent: {
          action: "type",
          target: { nameHint: "Password", roleHint: "textbox" },
        },
        value: "Hunter2!998877",
        status: "executed",
      },
    ]);

    expect(observedSpec).not.toContain("Hunter2!998877");
    expect(intentSpec).not.toContain("Hunter2!998877");
    expect(observedSpec).toContain("process.env.VTB_TYPE_VALUE");
    expect(intentSpec).toContain("process.env.VTB_TYPE_VALUE");
  });

  it("redacts hyphenated sk- tokens, GitHub tokens, and AWS access keys from fills", () => {
    const secrets = [
      "sk-proj-abc12345XYZ",
      "sk-ant-api03-secret99",
      "sk-live-51HxxxxYYYY",
      "ghp_abcdefghijklmnopqrstuv",
      "gho_abcdefghijklmnopqrstuv",
      "ghu_abcdefghijklmnopqrstuv",
      "ghs_abcdefghijklmnopqrstuv",
      "ghr_abcdefghijklmnopqrstuv",
      "github_pat_abcdefghijklmnopqrstuv",
      "AKIAIOSFODNN7EXAMPLE",
    ];
    const spec = exportPlaywrightSpec(
      secrets.map((value, index) => ({
        type: "act",
        action: "type",
        target: { role: "textbox", name: `Field${index}` },
        value,
        status: "executed",
      })),
    );

    for (const secret of secrets) {
      expect(spec).not.toContain(secret);
    }
    expect(spec).toContain("process.env.VTB_TYPE_VALUE");
  });

  it("redacts space-separated password phrases from comments, utterances, and skip reasons", () => {
    const ZH_PASSWORD = "\u5bc6\u7801";
    const spec = exportPlaywrightSpec(
      [
        {
          type: "step",
          step: "Use password SuperSecretPass999!",
          action: "click",
          target: { role: "button", name: "Continue" },
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          utterance: "password is MySecret!",
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          description: `${ZH_PASSWORD} Secret123!`,
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Delete" },
          status: "rejected",
          reason: "blocked because password is SkipSecret!",
          utterance: "click Delete",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Password" },
          utterance: "When the user clicks Password",
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          utterance: "Open the password field",
          status: "executed",
        },
      ],
      { includeSkipped: true },
    );

    expect(spec).not.toContain("SuperSecretPass999!");
    expect(spec).not.toContain("MySecret!");
    expect(spec).not.toContain("Secret123!");
    expect(spec).not.toContain("SkipSecret!");
    expect(spec).toContain("[redacted]");
    expect(spec).toContain("// When the user clicks Password");
    expect(spec).toContain("// Open the password field");
  });

  it("redacts Chinese fullwidth colons, spoken password phrases, and quoted multi-word passphrases", () => {
    const ZH_PASSWORD = "\u5bc6\u7801";
    const FULLWIDTH_COLON = "\uFF1A";
    const ZH_IS = "\u662f";
    const ZH_AS = "\u4e3a";
    const ZH_SECRET = "\u4e2d\u6587 \u7a7a\u683c \u53e3\u4ee4";
    const spec = exportPlaywrightSpec(
      [
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          utterance: `${ZH_PASSWORD}${FULLWIDTH_COLON}mySecret123`,
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          utterance: `${ZH_PASSWORD} ${FULLWIDTH_COLON} mySecret123`,
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          description: `${ZH_PASSWORD}${ZH_IS} mySecret123`,
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          description: `${ZH_PASSWORD}${ZH_IS}mySecret123`,
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          description: `${ZH_PASSWORD}${ZH_AS} mySecret123`,
          status: "executed",
        },
        {
          type: "step",
          step: 'password: "correct horse battery staple"',
          action: "click",
          target: { role: "button", name: "Continue" },
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          utterance: 'password="my secret phrase"',
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Delete" },
          status: "rejected",
          reason: `${ZH_PASSWORD}${FULLWIDTH_COLON}"${ZH_SECRET}"`,
          utterance: "click Delete",
        },
      ],
      { includeSkipped: true },
    );

    expect(spec).not.toContain("mySecret123");
    expect(spec).not.toContain("correct horse");
    expect(spec).not.toContain("battery staple");
    expect(spec).not.toContain("my secret phrase");
    expect(spec).not.toContain(ZH_SECRET);
    expect(spec).toContain("[redacted]");
  });

  it("redacts passphrase, JSON, escaped-quote, and fullwidth-equals secrets from comments", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        utterance: 'passphrase: "correct horse battery staple"',
        status: "executed",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        utterance: "\u53e3\u4ee4\uFF1AmySecret123",
        status: "executed",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        utterance: '{"password": "json secret value"}',
        status: "executed",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        utterance: 'password="has \\"escaped\\" quotes"',
        status: "executed",
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        utterance: "password\uFF1DmySecret123",
        status: "executed",
      },
    ]);

    expect(spec).not.toContain("correct horse");
    expect(spec).not.toContain("battery staple");
    expect(spec).not.toContain("mySecret123");
    expect(spec).not.toContain("json secret value");
    expect(spec).not.toContain("escaped");
    expect(spec).toContain("[redacted]");
  });

  it("redacts secrets and PII from BDD comments, spoken text, and skip reasons", () => {
    const spec = exportPlaywrightSpec(
      [
        {
          type: "step",
          step: "When the user types sk-proj-abc12345XYZ into Notes",
          action: "type",
          target: { label: "Notes" },
          value: "hello",
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Continue" },
          utterance: "email alice@example.test then continue",
          status: "executed",
        },
        {
          type: "act",
          action: "click",
          target: { role: "button", name: "Delete" },
          status: "rejected",
          reason: "blocked token ghp_abcdefghijklmnopqrstuv",
          utterance: "click Delete",
        },
      ],
      { includeSkipped: true },
    );

    expect(spec).not.toContain("sk-proj-abc12345XYZ");
    expect(spec).not.toContain("alice@example.test");
    expect(spec).not.toContain("ghp_abcdefghijklmnopqrstuv");
    expect(spec).toContain("[redacted]");
  });

  it("strips URL userinfo, redacts sensitive query params, and omits non-http schemes", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "observe",
        url: "https://alice:SuperSecretPass999!@example.com/login",
      },
      {
        type: "act",
        action: "navigate",
        url: "https://example.test/app?token=ghp_abcdefghijklmnopqrstuv&api_key=sk-proj-abc12345XYZ&q=ok",
        status: "executed",
      },
      {
        type: "act",
        action: "navigate",
        url: "javascript:alert(1)",
        status: "executed",
      },
    ]);

    expect(spec).not.toContain("SuperSecretPass999!");
    expect(spec).not.toContain("alice:");
    expect(spec).not.toContain("ghp_abcdefghijklmnopqrstuv");
    expect(spec).not.toContain("sk-proj-abc12345XYZ");
    expect(spec).not.toContain("javascript:");
    expect(spec).toContain("https://example.com/login");
    expect(spec).toContain("q=ok");
    expect(spec).toContain("[redacted]");
  });

  it("skips events with executed false even when status is missing", () => {
    const spec = exportPlaywrightSpec([
      {
        type: "act",
        action: "click",
        executed: false,
        target: { role: "button", name: "ExecutedFalse Btn" },
      },
      {
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        status: "executed",
      },
    ]);

    expect(spec).not.toContain("ExecutedFalse Btn");
    expect(spec).not.toContain(".click();\n  await page.getByRole(\"button\", { name: \"ExecutedFalse Btn\" })");
    expect(spec).toContain('await page.getByRole("button", { name: "Continue" }).click();');
    expect(spec.match(/\.click\(\)/g)?.length).toBe(1);
  });

  it("writes a spec file from the CLI and prints usage on --help", () => {
    const dir = mkdtempSync(join(tmpdir(), "vtb-pw-cli-"));
    const traceFile = join(dir, "session.jsonl");
    const outFile = join(dir, "recorded.spec.ts");
    writeFileSync(
      traceFile,
      `${JSON.stringify({
        type: "act",
        action: "click",
        target: { role: "button", name: "Continue" },
        status: "executed",
        utterance: "click Continue",
      })}\n`,
      "utf8",
    );

    const help = runPlaywrightExportCli(["--help"]);
    expect(help.exitCode).toBe(0);
    expect(help.stderr).toContain("--trace-file");
    expect(help.stdout).toBe("");

    const result = runPlaywrightExportCli([
      "--trace-file",
      traceFile,
      "--out",
      outFile,
      "--test-name",
      "recorded session",
    ]);
    expect(result.exitCode).toBe(0);
    const written = readFileSync(outFile, "utf8");
    expect(written).toContain('test("recorded session"');
    expect(written).toContain("// click Continue");
    expect(written).toContain('await page.getByRole("button", { name: "Continue" }).click();');
  });
});
