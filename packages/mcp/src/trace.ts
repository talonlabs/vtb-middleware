import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { detectForbiddenPii } from "@talonlabs/protocol";
import { redactPasswordSecrets } from "./password-redact.js";

export interface TraceEvent {
  ts?: string;
  type: string;
  requestId?: string;
  action?: string;
  target?: { role?: string; name?: string; context?: string };
  status?: string;
  reason?: string;
  snapshotId?: string;
  url?: string;
  title?: string;
  elementCount?: number;
  direction?: string;
  [key: string]: unknown;
}

export interface RiftDraftStep {
  executable: false;
  action: string;
  target?: { role?: string; name?: string; context?: string };
  url?: string;
  direction?: string;
}

export interface RiftDraftUnsupported {
  type: string;
  reason: string;
}

export interface RiftDraft {
  format: "rift-draft";
  executable: false;
  steps: RiftDraftStep[];
  unsupported: RiftDraftUnsupported[];
}

const SUPPORTED_ACTIONS = new Set(["click", "type", "select", "scroll", "navigate", "observe"]);
const SECRET_KEY = /token|secret|password|authorization|cookie|api[-_]?key/i;

export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.search = "";
    parsed.hash = "";
    parsed.username = "";
    parsed.password = "";
    return parsed.toString();
  } catch {
    return url.split("#")[0]?.split("?")[0] ?? url;
  }
}

function redactText(value: string): string {
  if (redactPasswordSecrets(value) !== value || detectForbiddenPii(value).length > 0) {
    return "[redacted]";
  }
  return value;
}

function sanitizeValue(key: string, value: unknown): unknown {
  if (SECRET_KEY.test(key)) {
    return undefined;
  }
  if (key === "text" || key === "value" || key === "typed" || key === "approvalToken") {
    return undefined;
  }
  if (typeof value === "string") {
    if (key === "url" || key.endsWith("Url")) {
      return redactUrl(value);
    }
    return redactText(value);
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => sanitizeValue(String(index), item)).filter((item) => item !== undefined);
  }
  if (value && typeof value === "object") {
    return sanitizeRecord(value as Record<string, unknown>);
  }
  return value;
}

function sanitizeRecord(input: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const sanitized = sanitizeValue(key, value);
    if (sanitized !== undefined) {
      output[key] = sanitized;
    }
  }
  return output;
}

export function sanitizeTraceEvent(event: TraceEvent): TraceEvent {
  return sanitizeRecord({ ...event, ts: event.ts ?? new Date().toISOString() }) as TraceEvent;
}

export class TraceRecorder {
  constructor(private readonly filePath: string) {
    mkdirSync(dirname(filePath), { recursive: true });
  }

  write(event: TraceEvent): void {
    const sanitized = sanitizeTraceEvent(event);
    appendFileSync(this.filePath, `${JSON.stringify(sanitized)}\n`, "utf8");
  }
}

export function readTraceFile(filePath: string): TraceEvent[] {
  const raw = readFileSync(filePath, "utf8");
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as TraceEvent);
}

export function convertTraceToRiftDraft(events: readonly TraceEvent[]): RiftDraft {
  const steps: RiftDraftStep[] = [];
  const unsupported: RiftDraftUnsupported[] = [];

  for (const event of events) {
    const sanitized = sanitizeTraceEvent(event);
    if (sanitized.type === "observe") {
      steps.push({
        executable: false,
        action: "observe",
        ...(sanitized.url ? { url: sanitized.url } : {}),
      });
      continue;
    }
    if (sanitized.type === "act") {
      const action = typeof sanitized.action === "string" ? sanitized.action : "";
      if (!SUPPORTED_ACTIONS.has(action) || action === "observe") {
        unsupported.push({
          type: action || "act",
          reason: "Action is not supported in a non-executable RIFT draft.",
        });
        continue;
      }
      const step: RiftDraftStep = {
        executable: false,
        action,
      };
      if (sanitized.target) {
        step.target = sanitized.target;
      }
      if (sanitized.url) {
        step.url = sanitized.url;
      }
      if (typeof sanitized.direction === "string") {
        step.direction = sanitized.direction;
      }
      steps.push(step);
      continue;
    }
    if (sanitized.type === "status" || sanitized.type === "cancel") {
      continue;
    }
    unsupported.push({
      type: sanitized.type,
      reason: "Trace event is not supported in a non-executable RIFT draft.",
    });
  }

  return {
    format: "rift-draft",
    executable: false,
    steps,
    unsupported,
  };
}
