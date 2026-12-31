import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { detectForbiddenPii } from "@talonlabs/protocol";
import { readTraceFile } from "./trace.js";

export interface PlaywrightExportTarget {
  role?: string;
  name?: string;
  label?: string;
  context?: string;
}

export interface PlaywrightExportIntent {
  action?: string;
  target?: {
    raw?: string;
    normalized?: string;
    nameHint?: string;
    roleHint?: string;
  } | null;
  parameters?: Record<string, unknown>;
  language?: {
    rawText?: string;
    normalizedText?: string;
  };
}

export interface PlaywrightExportEvent {
  type: string;
  action?: string;
  target?: PlaywrightExportTarget;
  url?: string;
  title?: string;
  status?: string;
  reason?: string;
  direction?: string;
  utterance?: string;
  step?: string;
  description?: string;
  label?: string;
  value?: string;
  text?: string;
  observed?: PlaywrightExportTarget;
  intent?: PlaywrightExportIntent;
  [key: string]: unknown;
}

export interface PlaywrightExportOptions {
  testName?: string;
  includeSkipped?: boolean;
}

export interface PlaywrightExportCliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const EXECUTED_STATUSES = new Set(["executed", "success", "completed", "ok"]);
const SKIPPED_STATUSES = new Set([
  "rejected",
  "canceled",
  "cancelled",
  "confirmation_required",
  "error",
  "preview",
  "pending",
  "declined",
]);
const SECRET_KEY = /token|secret|password|authorization|cookie|api[-_]?key/i;
const FILL_PLACEHOLDER = 'process.env.VTB_TYPE_VALUE ?? ""';
const DEFAULT_TEST_NAME = "VTB recorded session";
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g;
const TOKEN_REDACT_PATTERN =
  /\b(?:bearer\s+[A-Za-z0-9\-._~+/]+=*|sk-[A-Za-z0-9_-]{8,}|pk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|api[_-]?key\s*[:=]\s*\S+|token\s*[:=]\s*\S+)/gi;
const PASSWORD_LABEL = String.raw`(?:\b(?:password|passwd|pwd)\b|\u5bc6\u7801)`;
const PASSWORD_REDACT_PATTERN = new RegExp(
  `${PASSWORD_LABEL}(?:\\s*[:=]\\s*|\\s+is\\s+|\\s+(?=\\S*(?:\\d|[^\\w\\s])))\\S+`,
  "gi",
);
const URL_IN_TEXT_PATTERN = /\b[a-zA-Z][a-zA-Z0-9+.-]*:[^\s]+/g;

export function playwrightExportUsage(): string {
  return `talon-playwright-export --trace-file <path> --out <path>
                       [--test-name <name>]
                       [--include-skipped]`;
}

export function exportPlaywrightSpec(
  traceEvents: readonly PlaywrightExportEvent[],
  options: PlaywrightExportOptions = {},
): string {
  const testName = options.testName?.trim() || DEFAULT_TEST_NAME;
  const includeSkipped = options.includeSkipped === true;
  const lines: string[] = [
    'import { expect, test } from "@playwright/test";',
    "",
    `test(${quote(testName)}, async ({ page }) => {`,
  ];

  let lastGoto: string | undefined;

  for (const raw of traceEvents) {
    const event = normalizeEvent(raw);
    const executed = isExecuted(event);
    const stepComment = stepText(event);

    if (!executed) {
      if (includeSkipped) {
        lines.push(`  // skipped ${skipLabel(event)}: ${commentText(stepComment || describeEvent(event))}`);
        if (event.reason) {
          lines.push(`  // reason: ${commentText(event.reason)}`);
        }
      }
      continue;
    }

    if (event.type === "observe" || event.action === "observe") {
      if (stepComment) {
        lines.push(`  // ${commentText(stepComment)}`);
      } else if (event.url) {
        const observedUrl = safeUrl(event.url);
        if (observedUrl) {
          lines.push(`  // observe ${commentText(observedUrl)}`);
        }
      }
      const observeGoto = event.url ? safeUrl(event.url) : undefined;
      if (observeGoto && observeGoto !== lastGoto) {
        lines.push(`  await page.goto(${quote(observeGoto)});`);
        lastGoto = observeGoto;
      }
      lines.push("");
      continue;
    }

    const action = event.action;
    if (!action) {
      if (stepComment) {
        lines.push(`  // ${commentText(stepComment)}`);
        lines.push("");
      }
      continue;
    }

    if (stepComment) {
      lines.push(`  // ${commentText(stepComment)}`);
    }

    const statement = renderAction(event, action);
    if (statement) {
      lines.push(`  ${statement}`);
      if (action === "navigate" && event.url) {
        lastGoto = safeUrl(event.url) ?? lastGoto;
      }
    } else if (!stepComment) {
      lines.push(`  // unsupported action: ${commentText(action)}`);
    }
    lines.push("");
  }

  while (lines.at(-1) === "") {
    lines.pop();
  }
  lines.push("});", "");
  return lines.join("\n");
}

export function exportPlaywrightSpecFromFile(
  traceFile: string,
  options: PlaywrightExportOptions = {},
): string {
  return exportPlaywrightSpec(readTraceFile(traceFile) as PlaywrightExportEvent[], options);
}

export function runPlaywrightExportCli(argv: readonly string[]): PlaywrightExportCliResult {
  try {
    if (argv.includes("--help") || argv.includes("-h")) {
      return { exitCode: 0, stdout: "", stderr: `${playwrightExportUsage()}\n` };
    }

    let traceFile: string | undefined;
    let outFile: string | undefined;
    let testName: string | undefined;
    let includeSkipped = false;

    for (let index = 0; index < argv.length; index += 1) {
      const arg = argv[index];
      if (arg === "--trace-file") {
        traceFile = requiredValue(argv, ++index, "--trace-file");
        continue;
      }
      if (arg === "--out") {
        outFile = requiredValue(argv, ++index, "--out");
        continue;
      }
      if (arg === "--test-name") {
        testName = requiredValue(argv, ++index, "--test-name");
        continue;
      }
      if (arg === "--include-skipped") {
        includeSkipped = true;
        continue;
      }
      throw new Error(`Unknown argument: ${arg}`);
    }

    if (!traceFile) {
      throw new Error("--trace-file is required.");
    }
    if (!outFile) {
      throw new Error("--out is required.");
    }

    const spec = exportPlaywrightSpecFromFile(traceFile, {
      ...(testName ? { testName } : {}),
      includeSkipped,
    });
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, spec, "utf8");
    return { exitCode: 0, stdout: "", stderr: "" };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to export Playwright spec.";
    return { exitCode: 1, stdout: "", stderr: `${message}\n` };
  }
}

function requiredValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index];
  if (!value) {
    throw new Error(`${flag} requires a value.`);
  }
  return value;
}

function normalizeEvent(event: PlaywrightExportEvent): PlaywrightExportEvent {
  const intent = event.intent;
  const action =
    stringField(event.action) ??
    stringField(intent?.action) ??
    (event.type === "observe" ? "observe" : undefined);
  const target = mergeTarget(event);
  const utterance =
    stringField(event.utterance) ??
    stringField(intent?.language?.rawText) ??
    stringField(event.description);
  const value = firstSafeFillValue(event, target);

  const { text: _text, value: _value, ...rest } = event;
  return {
    ...rest,
    ...(action ? { action } : {}),
    ...(target ? { target } : {}),
    ...(utterance ? { utterance } : {}),
    ...(value !== undefined ? { value } : {}),
  };
}

function mergeTarget(event: PlaywrightExportEvent): PlaywrightExportTarget | undefined {
  const observed = event.observed;
  const recorded = event.target;
  const intentTarget = event.intent?.target;
  const role =
    stringField(observed?.role) ??
    stringField(recorded?.role) ??
    stringField(intentTarget?.roleHint);
  const name =
    stringField(observed?.name) ??
    stringField(recorded?.name) ??
    stringField(event.label) ??
    stringField(intentTarget?.nameHint) ??
    stringField(intentTarget?.normalized) ??
    stringField(intentTarget?.raw);
  const label =
    stringField(observed?.label) ??
    stringField(recorded?.label) ??
    stringField(event.label);
  const context = stringField(observed?.context) ?? stringField(recorded?.context);
  if (!role && !name && !label && !context) {
    return undefined;
  }
  return {
    ...(role ? { role } : {}),
    ...(name ? { name } : {}),
    ...(label ? { label } : {}),
    ...(context ? { context } : {}),
  };
}

function firstSafeFillValue(
  event: PlaywrightExportEvent,
  target: PlaywrightExportTarget | undefined,
): string | undefined {
  const candidates = [
    event.value,
    event.text,
    event.intent?.parameters?.text,
    event.intent?.parameters?.value,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0 && !isSecretValue(candidate, event, target)) {
      return candidate;
    }
  }
  return undefined;
}

function isSecretValue(
  value: string,
  event: PlaywrightExportEvent,
  target: PlaywrightExportTarget | undefined = event.target,
): boolean {
  if (detectForbiddenPii(value).length > 0) {
    return true;
  }
  const targetName = `${target?.name ?? ""} ${target?.label ?? ""} ${target?.role ?? ""} ${event.label ?? ""}`;
  return SECRET_KEY.test(value) || SECRET_KEY.test(targetName);
}

function isExecuted(event: PlaywrightExportEvent): boolean {
  if (event.executed === false) {
    return false;
  }
  const status = stringField(event.status)?.toLowerCase();
  if (!status) {
    return event.type === "observe" || event.type === "act" || event.type === "step" || Boolean(event.action);
  }
  if (SKIPPED_STATUSES.has(status)) {
    return false;
  }
  return EXECUTED_STATUSES.has(status);
}

function skipLabel(event: PlaywrightExportEvent): string {
  if (event.executed === false) {
    return "unexecuted";
  }
  return stringField(event.status)?.toLowerCase() ?? "unexecuted";
}

function stepText(event: PlaywrightExportEvent): string | undefined {
  return (
    stringField(event.step) ??
    stringField(event.utterance) ??
    stringField(event.description) ??
    describeEvent(event)
  );
}

function describeEvent(event: PlaywrightExportEvent): string {
  const action = event.action ?? event.type;
  const name = event.target?.name ?? event.target?.label;
  if (action === "navigate" && event.url) {
    return `navigate ${safeUrl(event.url) ?? "[redacted]"}`;
  }
  if (name) {
    return `${action} ${name}`;
  }
  if (event.url) {
    return `${action} ${safeUrl(event.url) ?? "[redacted]"}`;
  }
  return action;
}

function renderAction(event: PlaywrightExportEvent, action: string): string | undefined {
  if (action === "navigate") {
    if (!event.url) {
      return undefined;
    }
    const nextUrl = safeUrl(event.url);
    if (!nextUrl) {
      return undefined;
    }
    return `await page.goto(${quote(nextUrl)});`;
  }
  if (action === "scroll") {
    if (event.target?.name || event.target?.label || event.target?.role) {
      return `await ${locatorExpr(event, action)}.scrollIntoViewIfNeeded();`;
    }
    const direction = event.direction ?? "down";
    const delta = direction === "up" || direction === "left" ? -600 : 600;
    if (direction === "left" || direction === "right") {
      return `await page.mouse.wheel(${delta}, 0);`;
    }
    return `await page.mouse.wheel(0, ${delta});`;
  }
  if (action === "screenshot") {
    return "await page.screenshot();";
  }

  const locator = locatorExpr(event, action);
  if (action === "click") {
    return `await ${locator}.click();`;
  }
  if (action === "hover") {
    return `await ${locator}.hover();`;
  }
  if (action === "type") {
    const fillValue = event.value !== undefined ? quote(event.value) : FILL_PLACEHOLDER;
    return `await ${locator}.fill(${fillValue});`;
  }
  if (action === "select") {
    const selected =
      event.value ??
      (typeof event.intent?.parameters?.value === "string" ? event.intent.parameters.value : undefined);
    if (!selected || isSecretValue(selected, event)) {
      return `await ${locator}.selectOption(process.env.VTB_SELECT_VALUE ?? "");`;
    }
    return `await ${locator}.selectOption(${quote(selected)});`;
  }
  return undefined;
}

function locatorExpr(event: PlaywrightExportEvent, action: string): string {
  const target = event.target ?? {};
  const role = target.role;
  const name = target.name ?? target.label;
  const label = target.label ?? name;
  const preferLabel = action === "type" || action === "select" || role === "textbox" || role === "combobox";

  if (preferLabel && label) {
    return `page.getByLabel(${quote(label)})`;
  }
  if (role && name) {
    return `page.getByRole(${quote(role)}, { name: ${quote(name)} })`;
  }
  if (label && (action === "type" || action === "select")) {
    return `page.getByLabel(${quote(label)})`;
  }
  if (name) {
    return `page.getByText(${quote(name)})`;
  }
  return 'page.getByText("")';
}

function safeUrl(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }

  const hadUserinfo = Boolean(parsed.username || parsed.password);
  parsed.username = "";
  parsed.password = "";
  const redactedQuery = redactSensitiveQuery(hadUserinfo ? parsed.toString() : url);
  if (!hadUserinfo && redactedQuery === url) {
    return url;
  }
  return redactedQuery;
}

function redactSensitiveQuery(url: string): string {
  const hashIndex = url.indexOf("#");
  const withoutHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : "";
  const queryIndex = withoutHash.indexOf("?");
  if (queryIndex < 0) {
    return url;
  }

  const base = withoutHash.slice(0, queryIndex);
  const query = withoutHash.slice(queryIndex + 1);
  const nextQuery = query
    .split("&")
    .map((part) => {
      const separator = part.indexOf("=");
      const rawKey = separator >= 0 ? part.slice(0, separator) : part;
      const rawValue = separator >= 0 ? part.slice(separator + 1) : "";
      const key = decodeQueryPart(rawKey);
      const value = decodeQueryPart(rawValue);
      if (SECRET_KEY.test(key) || SECRET_KEY.test(value) || detectForbiddenPii(value).length > 0) {
        return `${rawKey}=[redacted]`;
      }
      return part;
    })
    .join("&");
  return `${base}?${nextQuery}${hash}`;
}

function decodeQueryPart(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function commentText(value: string): string {
  return redactSensitiveText(value.replace(/\r\n|\r|\n/g, " ").replace(/\s+/g, " ").trim());
}

function redactSensitiveText(value: string): string {
  let next = value.replace(URL_IN_TEXT_PATTERN, (candidate) => safeUrl(candidate) ?? "[redacted]");
  next = next
    .replace(PASSWORD_REDACT_PATTERN, "[redacted]")
    .replace(TOKEN_REDACT_PATTERN, "[redacted]")
    .replace(EMAIL_PATTERN, "[redacted]")
    .replace(PHONE_PATTERN, "[redacted]");
  if (detectForbiddenPii(next).length > 0) {
    return "[redacted]";
  }
  return next;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}
