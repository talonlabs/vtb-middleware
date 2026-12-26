import type { IntentIR, MatchCandidate } from "@talonlabs/protocol";
import { hasAction, type AdapterAction, type AdapterCapabilities } from "@talonlabs/adapter-spi";
import { RuntimeError } from "./errors.js";

const ADAPTER_VERBS = new Set(["click", "type", "select", "scroll", "navigate", "screenshot"]);

export function isAdapterActionVerb(
  action: IntentIR["action"],
): action is AdapterAction["type"] {
  return ADAPTER_VERBS.has(action);
}

export function toAdapterAction(
  intent: IntentIR,
  candidate: MatchCandidate | null,
  capabilities: AdapterCapabilities,
): AdapterAction {
  if (!isAdapterActionVerb(intent.action)) {
    throw new RuntimeError("UNSUPPORTED_ACTION", `Intent action ${intent.action} is not executable.`);
  }
  if (!hasAction(capabilities, intent.action)) {
    throw new RuntimeError(
      "UNSUPPORTED_ACTION",
      `Adapter ${capabilities.adapterId} does not support ${intent.action}.`,
    );
  }

  switch (intent.action) {
    case "click":
      return { type: "click", fingerprint: requireFingerprint(candidate) };
    case "type":
      return {
        type: "type",
        fingerprint: requireFingerprint(candidate),
        text: requireStringParameter(intent, ["text", "value"]),
      };
    case "select":
      return {
        type: "select",
        fingerprint: requireFingerprint(candidate),
        value: requireStringParameter(intent, ["value", "text"]),
      };
    case "scroll":
      return {
        type: "scroll",
        direction: readScrollDirection(intent),
        amount: readOptionalNumber(intent, "amount"),
        fingerprint: isPageLevelScroll(intent) ? undefined : candidate?.fingerprint,
      };
    case "navigate":
      return { type: "navigate", url: requireStringParameter(intent, ["url"]) };
    case "screenshot":
      return {
        type: "screenshot",
        fullPage: intent.parameters.fullPage === true,
      };
    default:
      throw new RuntimeError("UNSUPPORTED_ACTION", `Intent action ${intent.action} is not executable.`);
  }
}

function requireFingerprint(candidate: MatchCandidate | null): string {
  if (!candidate?.fingerprint) {
    throw new RuntimeError("NO_CANDIDATE", "An executable action requires a selected candidate.");
  }
  return candidate.fingerprint;
}

function requireStringParameter(intent: IntentIR, keys: string[]): string {
  for (const key of keys) {
    const value = intent.parameters[key];
    if (typeof value === "string" && value.length > 0) {
      return value;
    }
  }
  throw new RuntimeError(
    "VALIDATION_FAILED",
    `Intent ${intent.intentId} is missing required parameter ${keys.join(" or ")}.`,
  );
}

function readOptionalNumber(intent: IntentIR, key: string): number | undefined {
  const value = intent.parameters[key];
  return typeof value === "number" ? value : undefined;
}

function isPageLevelScroll(intent: IntentIR): boolean {
  const hint = (intent.target?.normalized || intent.target?.raw || intent.target?.nameHint || "")
    .trim()
    .toLowerCase();
  return hint.length === 0 || hint === "page" || hint === "window" || hint === "screen" || hint === "tab" || hint === "document";
}

function readScrollDirection(intent: IntentIR): "up" | "down" | "left" | "right" {
  const value = intent.parameters.direction;
  if (value === "up" || value === "down" || value === "left" || value === "right") {
    return value;
  }
  return "down";
}
