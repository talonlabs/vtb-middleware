import { classifyHighRiskAction, rejectEnvelope } from "@talonlabs/core";
import type { ConfidenceEnvelope, DOMSnapshot, IntentIR, InteractiveElement } from "@talonlabs/protocol";
import { mkdirSync, openSync, closeSync } from "node:fs";
import { dirname } from "node:path";

export const SAFETY_PRESETS = ["readonly-prod", "confirm-destructive", "strict-qa"] as const;

export type SafetyPreset = (typeof SAFETY_PRESETS)[number];

const MUTATING_ACTIONS = new Set(["click", "type", "select", "navigate"]);
const READ_CLICK_ROLES = new Set(["tab", "link", "treeitem", "menuitem"]);
const VIEW_PREFIX = /^(?:open|show|view|expand|collapse|details|more|previous|prev|back)\b/i;
const SEARCH_HINT = /\b(?:search|query|find|filter|lookup)\b/i;
const ACCOUNT_MUTATING =
  /\b(?:close account|change password|update profile|save changes|sign out|log out|logout|signout|deactivate|disable account|grant|authorize|invite|unsubscribe)\b/i;
const MUTATING_URL =
  /(?:^|[/?#&=_-])(?:delete|remove|destroy|checkout|purchase|payment|pay|transfer|wire|submit|logout|signout|sign-out|unsubscribe|revoke|reset|cancel)(?:$|[/?#&=_-])/i;

export function isSafetyPreset(value: string): value is SafetyPreset {
  return (SAFETY_PRESETS as readonly string[]).includes(value);
}

export function parseSafetyPreset(value: string): SafetyPreset {
  if (!isSafetyPreset(value)) {
    throw new Error(
      `Unknown preset: ${value}. Expected ${SAFETY_PRESETS.join(", ")}.`,
    );
  }
  return value;
}

export function assertStrictQaTraceReady(preset: SafetyPreset | undefined, traceFile: string | undefined): void {
  if (preset !== "strict-qa") {
    return;
  }
  if (!traceFile) {
    throw new Error("strict-qa requires a trace file. Pass --trace-file <path> or traceFile.");
  }
  assertTraceFileReady(traceFile);
}

export function assertTraceFileReady(traceFile: string): void {
  try {
    mkdirSync(dirname(traceFile), { recursive: true });
    const fd = openSync(traceFile, "a");
    closeSync(fd);
  } catch (error) {
    const message = error instanceof Error ? error.message : "trace file is not writable";
    throw new Error(`Trace file is not ready: ${traceFile} (${message})`);
  }
}

function selectedElement(snapshot: DOMSnapshot, envelope: ConfidenceEnvelope): InteractiveElement | null {
  const selectedId = envelope.selectedCandidate?.elementId;
  if (!selectedId) {
    return null;
  }
  return snapshot.elements.find((item) => item.elementId === selectedId) ?? null;
}

function labelsOf(intent: IntentIR, element: InteractiveElement | null): string[] {
  const values = [
    intent.target?.raw,
    intent.target?.normalized,
    intent.target?.nameHint,
    ...elementLabels(element),
  ];
  return values.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function elementLabels(element: InteractiveElement | null): string[] {
  if (!element) {
    return [];
  }
  const values = [
    element.accessibleName,
    element.text,
    element.attributes["aria-label"],
    element.attributes.title,
    element.attributes.placeholder,
    element.attributes.name,
  ];
  return values.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function isSubmitControl(element: InteractiveElement | null): boolean {
  if (!element) {
    return false;
  }
  const type = (element.attributes.type ?? "").toLowerCase();
  return type === "submit" || element.attributes["data-vtb-submit"] === "true";
}

function isSearchControl(element: InteractiveElement | null): boolean {
  if (!element) {
    return false;
  }
  const type = (element.attributes.type ?? "").toLowerCase();
  if (element.role === "searchbox" || type === "search") {
    return true;
  }
  return elementLabels(element).some((label) => SEARCH_HINT.test(label));
}

function resolveHref(href: string, baseUrl: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

function hasMutatingAnchorHref(element: InteractiveElement | null, snapshot: DOMSnapshot): boolean {
  if (!element) {
    return false;
  }
  const tag = element.tagName.trim().toLowerCase();
  const role = element.role.trim().toLowerCase();
  if (tag !== "a" && role !== "link") {
    return false;
  }
  const href = element.attributes.href;
  if (typeof href !== "string" || href.trim().length === 0) {
    return false;
  }
  return isMutatingNavigation(resolveHref(href, snapshot.url));
}

function isDestructiveElement(element: InteractiveElement | null): boolean {
  if (!element) {
    return false;
  }
  const haystack = elementLabels(element).join(" ");
  return classifyHighRiskAction(haystack).highRisk || ACCOUNT_MUTATING.test(haystack);
}

function isObservationalClick(element: InteractiveElement | null): boolean {
  if (!element) {
    return false;
  }
  if (isSubmitControl(element) || isDestructiveElement(element)) {
    return false;
  }
  const role = element.role.trim().toLowerCase();
  const tag = element.tagName.trim().toLowerCase();
  if (READ_CLICK_ROLES.has(role) || tag === "a" || tag === "summary") {
    return true;
  }
  if (element.attributes["aria-expanded"] !== undefined) {
    return true;
  }
  if (isSearchControl(element)) {
    return true;
  }
  return elementLabels(element).some((label) => VIEW_PREFIX.test(label.trim()));
}

function navigateUrl(intent: IntentIR): string | null {
  const url = intent.parameters.url;
  return typeof url === "string" && url.trim().length > 0 ? url : null;
}

function decodePercentEncodedRuns(value: string): string {
  return value.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%([0-9A-Fa-f]{2})/g, (_match, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16)),
      );
    }
  });
}

function decodeUrlPart(value: string): string {
  let current = value;
  for (let pass = 0; pass < 3; pass += 1) {
    const decoded = decodePercentEncodedRuns(current);
    if (decoded === current) {
      break;
    }
    current = decoded;
  }
  return current;
}

export function isMutatingNavigation(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return true;
    }
    const parts = [parsed.pathname, parsed.search, parsed.hash, url].map(decodeUrlPart);
    return parts.some((part) => MUTATING_URL.test(part));
  } catch {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) && !/^https?:/i.test(url)) {
      return true;
    }
    return MUTATING_URL.test(decodeUrlPart(url));
  }
}

function isReadonlyAllowed(intent: IntentIR, snapshot: DOMSnapshot, envelope: ConfidenceEnvelope): boolean {
  if (intent.action === "scroll") {
    return true;
  }
  if (intent.action === "navigate") {
    const url = navigateUrl(intent);
    return url !== null && !isMutatingNavigation(url);
  }
  const element = selectedElement(snapshot, envelope);
  if (intent.action === "type") {
    return isSearchControl(element);
  }
  if (intent.action === "click") {
    if (hasMutatingAnchorHref(element, snapshot)) {
      return false;
    }
    return isObservationalClick(element);
  }
  return false;
}

function isDestructiveAction(intent: IntentIR, snapshot: DOMSnapshot, envelope: ConfidenceEnvelope): boolean {
  if (intent.action === "navigate") {
    const url = navigateUrl(intent);
    return url === null || isMutatingNavigation(url);
  }
  const element = selectedElement(snapshot, envelope);
  const labels = labelsOf(intent, element);
  const haystack = labels.join(" ");
  if (classifyHighRiskAction(haystack).highRisk || ACCOUNT_MUTATING.test(haystack)) {
    return true;
  }
  if (isSubmitControl(element) || hasMutatingAnchorHref(element, snapshot) || isDestructiveElement(element)) {
    return true;
  }
  if (/\b(?:submit|send|publish|post|delete|remove|payment|pay|purchase|checkout)\b/i.test(haystack)) {
    if (/\bsubmit\b/i.test(haystack) && isSearchControl(element)) {
      return classifyHighRiskAction(haystack).highRisk;
    }
    return true;
  }
  return false;
}

function rejectPreset(
  intent: IntentIR,
  snapshot: DOMSnapshot,
  envelope: ConfidenceEnvelope,
  note: string,
): ConfidenceEnvelope {
  return rejectEnvelope({
    intentId: intent.intentId,
    snapshotId: snapshot.snapshotId,
    reason: "SAFETY_POLICY_BLOCK",
    envelope,
    note,
  });
}

function tightenToConfirm(envelope: ConfidenceEnvelope, note: string): ConfidenceEnvelope {
  if (envelope.decision !== "execute") {
    return envelope;
  }
  return {
    ...envelope,
    decision: "confirm",
    failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
    policyNotes: [...envelope.policyNotes, note],
  };
}

export function applySafetyPreset(
  preset: SafetyPreset,
  input: {
    intent: IntentIR;
    snapshot: DOMSnapshot;
    envelope: ConfidenceEnvelope;
  },
): ConfidenceEnvelope {
  const { intent, snapshot, envelope } = input;
  if (envelope.decision === "reject") {
    return envelope;
  }

  if (preset === "readonly-prod") {
    const element = selectedElement(snapshot, envelope);
    if (
      envelope.decision !== "execute" ||
      isDestructiveAction(intent, snapshot, envelope) ||
      isSubmitControl(element) ||
      hasMutatingAnchorHref(element, snapshot) ||
      !isReadonlyAllowed(intent, snapshot, envelope)
    ) {
      return rejectPreset(
        intent,
        snapshot,
        envelope,
        "readonly-prod blocks state-mutating or ambiguous actions.",
      );
    }
    return envelope;
  }

  if (preset === "confirm-destructive") {
    if (isDestructiveAction(intent, snapshot, envelope)) {
      return tightenToConfirm(
        envelope,
        "confirm-destructive requires human approval for destructive or account-mutating actions.",
      );
    }
    return envelope;
  }

  if (MUTATING_ACTIONS.has(intent.action)) {
    return tightenToConfirm(envelope, "strict-qa requires confirmation for mutating actions.");
  }
  return envelope;
}
