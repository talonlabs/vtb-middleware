import {
  SCHEMA_VERSION,
  parseIntentIR,
  parseVoiceInput,
  type IntentIR,
  type VoiceInput,
} from "@talonlabs/protocol";
import { classifyHighRiskAction } from "@talonlabs/core";
import { normalizeText } from "@talonlabs/matcher";
import { completeLanguageDetection, detectLanguage, normalizeTranscript } from "@talonlabs/voice-io";
import type { ActAction, Target } from "./schemas.js";

function languageFor(raw: string) {
  const detected = detectLanguage(raw);
  const normalized = normalizeTranscript(raw);
  return completeLanguageDetection(raw, detected);
}

function describeAction(action: ActAction): string {
  switch (action.type) {
    case "click":
      return `click ${action.target.name}`;
    case "type":
      return `type into ${action.target.name}`;
    case "select":
      return `select ${action.target.name}`;
    case "scroll":
      return action.target ? `scroll ${action.target.name}` : `scroll ${action.direction}`;
    case "navigate":
      return `navigate ${action.url}`;
  }
}

function targetDescriptor(target: Target, locale: IntentIR["language"]["locale"]): NonNullable<IntentIR["target"]> {
  const raw = target.name;
  return {
    raw,
    normalized: normalizeText(raw) || raw,
    locale,
    nameHint: raw,
    crossLingual: false,
    ...(target.role ? { roleHint: target.role } : {}),
    ...(target.ordinal ? { ordinal: target.ordinal } : {}),
  };
}

export function buildStructuredIntent(input: {
  sessionId: string;
  requestId: string;
  action: ActAction;
}): { intent: IntentIR; voice: VoiceInput; description: string } {
  const description = describeAction(input.action);
  const language = languageFor(description);
  const safetyText =
    input.action.type === "navigate" || input.action.type === "scroll"
      ? description
      : input.action.target.name;
  const classified = classifyHighRiskAction(safetyText);
  const requiresConfirmation = classified.highRisk;
  const target =
    input.action.type === "navigate"
      ? null
      : input.action.type === "scroll"
        ? input.action.target
          ? targetDescriptor(input.action.target, language.locale)
          : {
              raw: "page",
              normalized: "page",
              locale: language.locale,
              nameHint: "page",
              crossLingual: false,
            }
        : targetDescriptor(input.action.target, language.locale);
  const intent = parseIntentIR({
    schemaVersion: SCHEMA_VERSION,
    intentId: `intent_${input.requestId}`,
    sessionId: input.sessionId,
    utteranceId: input.requestId,
    action: input.action.type,
    target,
    parameters: parametersFor(
      input.action,
      input.action.type === "navigate"
        ? undefined
        : input.action.type === "scroll"
          ? input.action.target
          : input.action.target,
    ),
    language: {
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      rawText: description,
      normalizedText: normalizeTranscript(description),
    },
    safety: {
      riskLevel: requiresConfirmation ? "high" : "low",
      requiresConfirmation,
      reasons: classified.reasons,
    },
  });

  const voice = parseVoiceInput({
    schemaVersion: SCHEMA_VERSION,
    sessionId: input.sessionId,
    utteranceId: input.requestId,
    sequence: 1,
    kind: "final",
    transcript: {
      raw: description,
      normalized: normalizeTranscript(description),
    },
    locale: language.locale,
    language: {
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      rawText: description,
      normalizedText: normalizeTranscript(description),
    },
    bargeIn: { active: false },
    timestamp: new Date().toISOString(),
  });

  return { intent, voice, description };
}

function parametersFor(action: ActAction, target?: Target): IntentIR["parameters"] {
  const parameters: IntentIR["parameters"] = {};
  if (target?.context) {
    parameters.context = target.context;
  }
  switch (action.type) {
    case "click":
      return parameters;
    case "type":
      return { ...parameters, text: action.text };
    case "select":
      return { ...parameters, value: action.value };
    case "scroll":
      return {
        ...parameters,
        direction: action.direction,
        ...(action.amount !== undefined ? { amount: action.amount } : {}),
      };
    case "navigate":
      return { url: action.url };
  }
}
