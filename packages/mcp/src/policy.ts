import {
  classifyHighRiskAction,
  type FinalDecisionPolicy,
} from "@talonlabs/core";
import type { ConfidenceEnvelope, DOMSnapshot, IntentIR, InteractiveElement } from "@talonlabs/protocol";
import { rejectEnvelope } from "@talonlabs/core";
import { applySafetyPreset, type SafetyPreset } from "./presets.js";

export type AgentMode = "guarded" | "confirm-all" | "read-only";

const AGENT_CONFIRM_TERMS = [
  "submit",
  "send",
  "publish",
  "post",
  "grant",
  "authorize",
  "approve",
  "invite",
  "unsubscribe",
  "sign out",
  "log out",
  "logout",
  "signout",
  "delete",
  "remove",
  "payment",
  "pay",
  "purchase",
  "checkout",
  "transfer",
  "wire",
] as const;

const AGENT_CONFIRM_CHINESE = [
  "\u63d0\u4ea4",
  "\u53d1\u9001",
  "\u53d1\u5e03",
  "\u6388\u6743",
  "\u6279\u51c6",
  "\u9080\u8bf7",
  "\u9000\u8ba2",
  "\u9000\u51fa",
  "\u6ce8\u9500",
  "\u5220\u9664",
  "\u79fb\u9664",
  "\u4ed8\u6b3e",
  "\u652f\u4ed8",
  "\u8f6c\u8d26",
  "\u7535\u6c47",
] as const;

const VIEW_PREFIX = /^(?:open|show|view)\s+/i;
const SEARCH_HINT = /\b(?:search|query|find|filter|lookup)\b|\u641c\u7d22|\u67e5\u8be2|\u7b5b\u9009/iu;
const SENSITIVE_FIELD =
  /password|passcode|one[-\s]?time|otp|card number|credit card|cvv|cvc|\u5bc6\u7801|\u9a8c\u8bc1\u7801/iu;
const SENSITIVE_AUTOCOMPLETE = new Set([
  "current-password",
  "new-password",
  "one-time-code",
  "cc-number",
  "cc-csc",
  "cc-exp",
  "cc-exp-month",
  "cc-exp-year",
]);

function stripViewPrefix(value: string): string {
  return value.replace(VIEW_PREFIX, "").trim();
}

function labelsOf(intent: IntentIR, element: InteractiveElement | null): string[] {
  const values = [
    intent.target?.raw,
    intent.target?.normalized,
    intent.target?.nameHint,
    element?.accessibleName,
    element?.text,
    element?.attributes["aria-label"],
    element?.attributes.title,
  ];
  return values.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
}

function hasAgentConfirmTerm(text: string): boolean {
  const lowered = text.toLowerCase();
  if (AGENT_CONFIRM_TERMS.some((term) => lowered.includes(term))) {
    return true;
  }
  return AGENT_CONFIRM_CHINESE.some((term) => text.includes(term));
}

function isSearchControl(element: InteractiveElement | null, labels: string[]): boolean {
  if (!element) {
    return labels.some((label) => SEARCH_HINT.test(label));
  }
  const type = (element.attributes.type ?? "").toLowerCase();
  if (element.role === "searchbox" || type === "search") {
    return true;
  }
  return labels.some((label) => SEARCH_HINT.test(label));
}

export function isSensitiveField(element: InteractiveElement | null): boolean {
  if (!element) {
    return false;
  }
  const type = (element.attributes.type ?? "").toLowerCase();
  if (type === "password") {
    return true;
  }
  const autocomplete = (element.attributes.autocomplete ?? "").toLowerCase();
  if (SENSITIVE_AUTOCOMPLETE.has(autocomplete)) {
    return true;
  }
  const haystack = [
    element.accessibleName,
    element.text,
    element.attributes["aria-label"] ?? "",
    element.attributes.name ?? "",
    element.attributes.placeholder ?? "",
  ].join(" ");
  return SENSITIVE_FIELD.test(haystack);
}

export function agentActionRequiresConfirmation(
  intent: IntentIR,
  snapshot: DOMSnapshot,
  envelope: ConfidenceEnvelope,
): boolean {
  const selectedId = envelope.selectedCandidate?.elementId;
  const element = selectedId
    ? snapshot.elements.find((item) => item.elementId === selectedId) ?? null
    : null;
  const labels = labelsOf(intent, element);
  const haystack = labels.join(" ");
  const stripped = labels.map(stripViewPrefix).join(" ");

  if (classifyHighRiskAction(haystack).highRisk || classifyHighRiskAction(stripped).highRisk) {
    return true;
  }
  if (hasAgentConfirmTerm(haystack) || hasAgentConfirmTerm(stripped)) {
    if (/\bsubmit\b/i.test(haystack) && isSearchControl(element, labels)) {
      return classifyHighRiskAction(stripped).highRisk;
    }
    return true;
  }
  return false;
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

export function createAgentDecisionPolicy(mode: AgentMode, preset?: SafetyPreset): FinalDecisionPolicy {
  return ({ intent, snapshot, envelope }) => {
    const decided = applyModePolicy(mode, { intent, snapshot, envelope });
    if (!preset) {
      return decided;
    }
    return applySafetyPreset(preset, { intent, snapshot, envelope: decided });
  };
}

function applyModePolicy(
  mode: AgentMode,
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

  if (mode === "read-only" && (intent.action === "click" || intent.action === "type" || intent.action === "select")) {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId: snapshot.snapshotId,
      reason: "SAFETY_POLICY_BLOCK",
      envelope,
      note: "Read-only mode rejects click, type, and select.",
    });
  }

  if (
    envelope.failClosedReason === "AMBIGUOUS_DUPLICATE_NAME" ||
    (envelope.selectedCandidate === null && envelope.candidates.length > 1 && intent.action !== "navigate")
  ) {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId: snapshot.snapshotId,
      reason: "AMBIGUOUS_DUPLICATE_NAME",
      envelope,
      note: "Agent mode rejects unresolved duplicate targets.",
    });
  }

  const selectedId = envelope.selectedCandidate?.elementId;
  const element = selectedId
    ? snapshot.elements.find((item) => item.elementId === selectedId) ?? null
    : null;

  if (intent.action === "type" && isSensitiveField(element)) {
    return rejectEnvelope({
      intentId: intent.intentId,
      snapshotId: snapshot.snapshotId,
      reason: "SAFETY_POLICY_BLOCK",
      envelope,
      note: "Typing into password, one-time-code, or payment-card fields is blocked.",
    });
  }

  if (mode === "confirm-all" && (intent.action === "click" || intent.action === "type" || intent.action === "select")) {
    return tightenToConfirm(envelope, "confirm-all mode requires human approval.");
  }

  if (agentActionRequiresConfirmation(intent, snapshot, envelope)) {
    return tightenToConfirm(
      envelope,
      "Agent policy requires confirmation for the requested action or resolved element.",
    );
  }

  return envelope;
}
