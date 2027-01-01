import { detectForbiddenPii } from "@talonlabs/protocol";
import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";
import type { AdapterCapabilities } from "@talonlabs/adapter-spi";
import { redactPasswordSecrets } from "./password-redact.js";
import type { ObserveInput } from "./schemas.js";

export const MAX_OBSERVE_BYTES = 12_000;
export const MAX_OBSERVE_ELEMENTS = 50;
const DEFAULT_LIMIT = 20;
export const INVALID_CURSOR = "INVALID_CURSOR";

export interface ObservedElement {
  role: string;
  name: string;
  context?: string;
  enabled: boolean;
  ordinal?: number;
  href?: string;
}

export interface Observation {
  snapshotId: string;
  url: string;
  title: string;
  untrusted: true;
  capabilities: {
    adapterId: string;
    actions: string[];
  };
  sessionState: string;
  elements: ObservedElement[];
  truncated: boolean;
  nextCursor?: string;
}

export class InvalidCursorError extends Error {
  constructor() {
    super(INVALID_CURSOR);
    this.name = "InvalidCursorError";
  }
}

interface CursorPayload {
  v: 1;
  snapshotId: string;
  filter: string;
  offset: number;
}

function redact(value: string): string {
  if (redactPasswordSecrets(value) !== value || detectForbiddenPii(value).length > 0) {
    return "[redacted]";
  }
  return value;
}

function contextOf(element: InteractiveElement): string | undefined {
  const parts = [
    element.landmark,
    element.attributes["data-row-label"],
    element.attributes["data-ancestor"],
    element.attributes["data-context"],
  ].filter((value): value is string => typeof value === "string" && value.trim().length > 0);
  return parts.length > 0 ? parts.join(" / ") : undefined;
}

export function isInViewport(element: InteractiveElement, snapshot: DOMSnapshot): boolean {
  const box = element.boundingBox;
  if (box.width <= 0 || box.height <= 0) {
    return false;
  }
  return (
    box.y < snapshot.viewport.height &&
    box.y + box.height > 0 &&
    box.x < snapshot.viewport.width &&
    box.x + box.width > 0
  );
}

function matchesQuery(
  element: InteractiveElement,
  snapshot: DOMSnapshot,
  query: ObserveInput,
): boolean {
  if (query.role && element.role !== query.role) {
    return false;
  }
  if (query.viewport === true && !isInViewport(element, snapshot)) {
    return false;
  }
  if (!query.query) {
    return true;
  }
  const haystack = `${element.accessibleName} ${element.text} ${contextOf(element) ?? ""}`.toLowerCase();
  return haystack.includes(query.query.toLowerCase());
}

export function observeFilterKey(query: ObserveInput): string {
  const limit = Math.min(query.limit ?? DEFAULT_LIMIT, MAX_OBSERVE_ELEMENTS);
  return [query.query ?? "", query.role ?? "", query.viewport === true ? "1" : "0", String(limit)].join("|");
}

export function pageFingerprint(snapshot: DOMSnapshot): string {
  return JSON.stringify({
    url: snapshot.url,
    title: snapshot.title,
    viewport: snapshot.viewport,
    elements: snapshot.elements.map((element) => [
      element.elementId,
      element.fingerprint,
      element.role,
      element.accessibleName,
      element.visible,
      element.enabled,
      element.boundingBox,
    ]),
  });
}

export function encodeObserveCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeObserveCursor(cursor: string): CursorPayload {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<CursorPayload>;
    if (
      parsed.v !== 1 ||
      typeof parsed.snapshotId !== "string" ||
      parsed.snapshotId.length === 0 ||
      typeof parsed.filter !== "string" ||
      typeof parsed.offset !== "number" ||
      !Number.isInteger(parsed.offset) ||
      parsed.offset < 0
    ) {
      throw new InvalidCursorError();
    }
    return {
      v: 1,
      snapshotId: parsed.snapshotId,
      filter: parsed.filter,
      offset: parsed.offset,
    };
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      throw error;
    }
    throw new InvalidCursorError();
  }
}

export function buildObservation(input: {
  snapshot: DOMSnapshot;
  capabilities: AdapterCapabilities;
  sessionState: string;
  query: ObserveInput;
}): Observation {
  const visible = input.snapshot.elements.filter((element) => element.visible);
  const nameCounts = new Map<string, number>();
  for (const element of visible) {
    nameCounts.set(element.accessibleName, (nameCounts.get(element.accessibleName) ?? 0) + 1);
  }
  const filtered = visible.filter((element) => matchesQuery(element, input.snapshot, input.query));
  const limit = Math.min(input.query.limit ?? DEFAULT_LIMIT, MAX_OBSERVE_ELEMENTS);
  const filter = observeFilterKey(input.query);
  let start = 0;
  if (input.query.cursor) {
    const cursor = decodeObserveCursor(input.query.cursor);
    if (cursor.snapshotId !== input.snapshot.snapshotId || cursor.filter !== filter) {
      throw new InvalidCursorError();
    }
    if (cursor.offset > filtered.length) {
      throw new InvalidCursorError();
    }
    start = cursor.offset;
  }
  const slice = filtered.slice(start, start + limit);

  const seen = new Map<string, number>();
  for (const element of filtered.slice(0, start)) {
    seen.set(element.accessibleName, (seen.get(element.accessibleName) ?? 0) + 1);
  }

  const elements: ObservedElement[] = slice.map((element) => {
    const count = nameCounts.get(element.accessibleName) ?? 1;
    const ordinal = (seen.get(element.accessibleName) ?? 0) + 1;
    seen.set(element.accessibleName, ordinal);
    const observed: ObservedElement = {
      role: element.role,
      name: redact(element.accessibleName),
      enabled: element.enabled,
    };
    const context = contextOf(element);
    if (context) {
      observed.context = redact(context);
    }
    if (count > 1) {
      observed.ordinal = ordinal;
    }
    if (element.href) {
      observed.href = redact(element.href);
    }
    return observed;
  });

  const observation: Observation = {
    snapshotId: input.snapshot.snapshotId,
    url: input.snapshot.url,
    title: redact(input.snapshot.title),
    untrusted: true,
    capabilities: {
      adapterId: input.capabilities.adapterId,
      actions: [...input.capabilities.actions],
    },
    sessionState: input.sessionState,
    elements,
    truncated: start + slice.length < filtered.length,
  };
  if (observation.truncated) {
    observation.nextCursor = encodeObserveCursor({
      v: 1,
      snapshotId: input.snapshot.snapshotId,
      filter,
      offset: start + slice.length,
    });
  }

  let serialized = JSON.stringify(observation);
  while (
    (observation.elements.length > MAX_OBSERVE_ELEMENTS ||
      Buffer.byteLength(serialized, "utf8") > MAX_OBSERVE_BYTES) &&
    observation.elements.length > 0
  ) {
    observation.elements.pop();
    observation.truncated = true;
    observation.nextCursor = encodeObserveCursor({
      v: 1,
      snapshotId: input.snapshot.snapshotId,
      filter,
      offset: start + observation.elements.length,
    });
    serialized = JSON.stringify(observation);
  }
  return observation;
}
