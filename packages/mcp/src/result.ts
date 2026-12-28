import type { ConfidenceEnvelope, DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";
import type { VtbMcpResult } from "./schemas.js";

const MAX_RECEIPT_BYTES = 2_000;
const MAX_LABEL = 80;

function clip(value: string, max = MAX_LABEL): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}...`;
}

function contextOf(element: InteractiveElement | undefined): string | undefined {
  if (!element) {
    return undefined;
  }
  const parts = [
    element.landmark,
    element.attributes["data-row-label"],
    element.attributes["data-ancestor"],
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  return parts.length > 0 ? clip(parts.join(" / ")) : undefined;
}

export function targetFromEnvelope(
  envelope: ConfidenceEnvelope | null,
  snapshot: DOMSnapshot | null,
): VtbMcpResult["target"] | undefined {
  const selected = envelope?.selectedCandidate;
  if (!selected || !snapshot) {
    return undefined;
  }
  const element = snapshot.elements.find((item) => item.elementId === selected.elementId);
  if (!element) {
    return undefined;
  }
  const target: NonNullable<VtbMcpResult["target"]> = {
    role: element.role,
    name: clip(element.accessibleName),
  };
  const context = contextOf(element);
  if (context) {
    target.context = context;
  }
  return target;
}

export function candidatesFromEnvelope(
  envelope: ConfidenceEnvelope | null,
  snapshot: DOMSnapshot | null,
): VtbMcpResult["candidates"] | undefined {
  if (!envelope || !snapshot) {
    return undefined;
  }
  const candidates = envelope.candidates.slice(0, 3).flatMap((candidate) => {
    const element = snapshot.elements.find((item) => item.elementId === candidate.elementId);
    if (!element) {
      return [];
    }
    return [
      {
        role: element.role,
        name: clip(element.accessibleName),
        ...(contextOf(element) ? { context: contextOf(element) } : {}),
      },
    ];
  });
  return candidates.length > 0 ? candidates : undefined;
}

export function compactResult(result: VtbMcpResult): VtbMcpResult {
  const next: VtbMcpResult = { ...result };
  if (next.target) {
    next.target = {
      ...next.target,
      name: clip(next.target.name),
      ...(next.target.context ? { context: clip(next.target.context) } : {}),
    };
  }
  if (next.reason) {
    next.reason = clip(next.reason, 160);
  }
  let serialized = JSON.stringify(next);
  while (serialized.length > MAX_RECEIPT_BYTES && next.candidates && next.candidates.length > 0) {
    next.candidates = next.candidates.slice(0, next.candidates.length - 1);
    serialized = JSON.stringify(next);
  }
  return next;
}

export function toolPayload(result: VtbMcpResult, isError = false) {
  const compacted = compactResult(result);
  return {
    content: [{ type: "text" as const, text: JSON.stringify(compacted) }],
    structuredContent: compacted,
    ...(isError ? { isError: true } : {}),
  };
}
