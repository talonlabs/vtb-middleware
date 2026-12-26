import {
  SCHEMA_VERSION,
  type DOMSnapshot,
  type InteractiveElement,
  type Locale,
} from "@talonlabs/protocol";

export interface AgentBrowserRef {
  role?: string;
  name?: string;
  fingerprint?: string;
  elementId?: string;
  tagName?: string;
  text?: string;
  attributes?: Record<string, string>;
  boundingBox?: { x: number; y: number; width: number; height: number };
  visible?: boolean;
  enabled?: boolean;
  focused?: boolean;
}

export interface AgentBrowserSnapshotData {
  snapshot?: string;
  refs?: Record<string, AgentBrowserRef>;
  origin?: string;
  url?: string;
  title?: string;
  viewport?: { width: number; height: number };
}

export interface ResolvedAgentTarget {
  fingerprint: string;
  ref: string;
  role: string;
  accessibleName: string;
  tagName: string;
  visible: boolean;
  enabled: boolean;
  stableKey?: string;
}

const DEFAULT_BOX = { x: 0, y: 0, width: 0, height: 0 };

const KNOWN_HINT_KEYS: Record<string, true> = {
  id: true,
  name: true,
  type: true,
  role: true,
  disabled: true,
  inert: true,
  hidden: true,
  value: true,
  href: true,
  title: true,
  "data-testid": true,
  "data-test": true,
  "data-value": true,
  options: true,
};

function normalizeAttributeKey(key: string): string {
  return key.trim().toLowerCase();
}

function isKnownHintKey(key: string): boolean {
  return (
    KNOWN_HINT_KEYS[key] === true ||
    key.startsWith("aria-") ||
    key.startsWith("data-")
  );
}

function stableIdentityKey(attributes: Record<string, string>): string | undefined {
  const id = attributes.id?.trim();
  if (id) {
    return `id:${id}`;
  }
  const testId = (attributes["data-testid"] ?? attributes["data-test"] ?? "").trim();
  if (testId) {
    return `testid:${testId}`;
  }
  return undefined;
}

function hasDisabledAttributes(attributes: Record<string, string>): boolean {
  if (attributes.disabled !== undefined) {
    return true;
  }
  if ((attributes["aria-disabled"] ?? "").trim().toLowerCase() === "true") {
    return true;
  }
  return attributes.inert !== undefined;
}

function hasHiddenAttributes(attributes: Record<string, string>): boolean {
  if (attributes.hidden !== undefined) {
    return true;
  }
  if ((attributes["aria-hidden"] ?? "").trim().toLowerCase() === "true") {
    return true;
  }
  if (attributes.inert !== undefined) {
    return true;
  }
  const style = (attributes.style ?? "").toLowerCase();
  return (
    /display\s*:\s*none\b/.test(style) ||
    /visibility\s*:\s*hidden\b/.test(style) ||
    /(?:left|top)\s*:\s*-\d{3,}/.test(style)
  );
}

function duplicateKeysFor(
  element: InteractiveElement & { ref: string },
  fingerprint: string,
): string[] {
  const keys: string[] = [];
  if (element.attributes.id) {
    keys.push(`id:${element.attributes.id}`);
  }
  if (element.attributes.name) {
    keys.push(`name:${element.attributes.name}`);
  }
  if (element.attributes["data-testid"]) {
    keys.push(`testid:${element.attributes["data-testid"]}`);
  }
  keys.push(`ref:${element.ref}`);
  keys.push(`fingerprint:${fingerprint}`);
  keys.push(`role:${element.role}`);
  keys.push(
    `bbox:${Math.round(element.boundingBox.x)},${Math.round(element.boundingBox.y)}`,
  );
  if (element.focused) {
    keys.push("focused");
  }
  return [...new Set(keys)];
}

export function parseSnapshotPayload(data: unknown): AgentBrowserSnapshotData {
  if (!data || typeof data !== "object") {
    return {};
  }
  return data as AgentBrowserSnapshotData;
}

export function buildSnapshotFromAgentBrowser(input: {
  sessionId: string;
  snapshotId: string;
  data: AgentBrowserSnapshotData;
  includeHidden: boolean;
}): { snapshot: DOMSnapshot; targets: Map<string, ResolvedAgentTarget> } {
  const textRefs = parseRefsFromText(input.data.snapshot ?? "");
  const refs: Record<string, AgentBrowserRef> = { ...textRefs };
  for (const [ref, value] of Object.entries(input.data.refs ?? {})) {
    const existing = refs[ref];
    refs[ref] = existing
      ? {
          ...existing,
          ...value,
          attributes: {
            ...(existing.attributes ?? {}),
            ...(value.attributes ?? {}),
          },
        }
      : value;
  }
  const parsedMeta = parseSnapshotHeader(input.data.snapshot ?? "");
  const used = new Set<string>();
  const targets = new Map<string, ResolvedAgentTarget>();
  const draft: Array<InteractiveElement & { ref: string }> = [];

  for (const [ref, value] of Object.entries(refs)) {
    const attributes: Record<string, string> = {};
    for (const [key, raw] of Object.entries(value.attributes ?? {})) {
      attributes[key] = String(raw);
    }
    const visible = (value.visible ?? true) && !hasHiddenAttributes(attributes);
    if (!input.includeHidden && !visible) {
      continue;
    }
    const enabled = (value.enabled ?? true) && !hasDisabledAttributes(attributes);
    const fingerprint = fingerprintFor(ref, value, attributes, used);
    used.add(fingerprint);
    const accessibleName = collapseText(value.name ?? "");
    const role = normalizeRoleText(value.role) || "generic";
    const stableKey = stableIdentityKey(attributes);
    targets.set(fingerprint, {
      fingerprint,
      ref,
      role,
      accessibleName,
      tagName: (value.tagName ?? "").trim().toLowerCase(),
      visible,
      enabled,
      ...(stableKey ? { stableKey } : {}),
    });
    draft.push({
      ref,
      elementId: value.elementId || `el_${ref}`,
      fingerprint,
      role,
      accessibleName,
      text: collapseText(value.text ?? accessibleName),
      tagName: value.tagName || tagFromRole(role),
      attributes,
      boundingBox: { ...(value.boundingBox ?? DEFAULT_BOX) },
      visible,
      enabled,
      focused: value.focused ?? false,
      duplicateName: {
        ambiguous: false,
        duplicateCount: 1,
        sharedAccessibleName: null,
        disambiguationKeys: [],
      },
      languageHints: {
        accessibleNameLocale: detectLocale(accessibleName),
        textLocale: detectLocale(value.text ?? accessibleName),
      },
    });
  }

  const nameCounts = new Map<string, number>();
  for (const element of draft) {
    if (element.accessibleName.length > 0) {
      nameCounts.set(element.accessibleName, (nameCounts.get(element.accessibleName) ?? 0) + 1);
    }
  }

  attachSelectOptionAttributes(draft);

  const elements: InteractiveElement[] = draft.map((element) => {
    const duplicateCount = nameCounts.get(element.accessibleName) ?? 0;
    const ambiguous = duplicateCount > 1;
    const { ref: _ref, ...rest } = element;
    return {
      ...rest,
      duplicateName: {
        ambiguous,
        duplicateCount: Math.max(duplicateCount, 1),
        sharedAccessibleName: ambiguous ? element.accessibleName : null,
        disambiguationKeys: ambiguous
          ? duplicateKeysFor(element, element.fingerprint)
          : [],
      },
    };
  });

  const snapshot: DOMSnapshot = {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: input.snapshotId,
    sessionId: input.sessionId,
    url: input.data.url || input.data.origin || parsedMeta.url || "about:blank",
    title: input.data.title || parsedMeta.title || "",
    capturedAt: new Date().toISOString(),
    viewport: {
      width: Math.max(1, input.data.viewport?.width ?? 1280),
      height: Math.max(1, input.data.viewport?.height ?? 720),
    },
    pageLanguage: "unknown",
    elements,
  };

  return { snapshot, targets };
}

function attachSelectOptionAttributes(elements: InteractiveElement[]): void {
  let current: InteractiveElement | null = null;
  const collected = new Map<InteractiveElement, string[]>();

  const remember = (element: InteractiveElement, value: string): void => {
    const token = value.trim();
    if (!token) {
      return;
    }
    const existing = collected.get(element) ?? [];
    if (!existing.includes(token)) {
      existing.push(token);
    }
    collected.set(element, existing);
  };

  for (const element of elements) {
    const role = element.role.trim().toLowerCase();
    const tag = element.tagName.trim().toLowerCase();
    if (tag === "select" || role === "combobox" || role === "listbox") {
      current = element;
      for (const token of (element.attributes.options ?? "").split(/[|,]/)) {
        remember(element, token);
      }
      continue;
    }
    if (current && role === "option") {
      remember(current, element.accessibleName || element.text);
      const value = element.attributes.value ?? element.attributes["data-value"] ?? "";
      remember(current, value);
      continue;
    }
    if (role !== "option") {
      current = null;
    }
  }

  for (const [element, options] of collected) {
    if (options.length > 0) {
      element.attributes = { ...element.attributes, options: options.join(",") };
    }
  }
}

function fingerprintFor(
  ref: string,
  value: AgentBrowserRef,
  attributes: Record<string, string>,
  used: Set<string>,
): string {
  if (value.fingerprint && !used.has(value.fingerprint)) {
    return value.fingerprint;
  }
  const id = attributes.id?.trim();
  if (id) {
    const candidate = `fp_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  const fallback = `fp_${ref.replace(/[^a-zA-Z0-9]+/g, "_")}`;
  if (!used.has(fallback)) {
    return fallback;
  }
  let index = 1;
  let candidate = `${fallback}_${index}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${fallback}_${index}`;
  }
  return candidate;
}

function unescapeQuoted(value: string): string {
  return value.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
}

function parseHintAttributes(text: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const hintMatch = /hint\s*=\s*"([^"]*)"/i.exec(text);
  const source = hintMatch ? `${hintMatch[1] ?? ""} ${text}` : text;
  const pairPattern = /\b([a-zA-Z][a-zA-Z0-9_-]*)\s*[:=]\s*(?:"([^"]*)"|'([^']*)'|([^\s;,\]}]+))/g;
  let match: RegExpExecArray | null = pairPattern.exec(source);
  while (match) {
    const key = normalizeAttributeKey(match[1] ?? "");
    if (isKnownHintKey(key)) {
      const value = match[2] ?? match[3] ?? match[4] ?? "";
      attributes[key] = unescapeQuoted(value.trim());
    }
    match = pairPattern.exec(source);
  }
  const booleanPattern = /(?<![a-zA-Z0-9-])(disabled|inert|hidden)\b/gi;
  let booleanMatch: RegExpExecArray | null = booleanPattern.exec(source);
  while (booleanMatch) {
    const key = normalizeAttributeKey(booleanMatch[1] ?? "");
    if (key.length > 0 && attributes[key] === undefined) {
      attributes[key] = "true";
    }
    booleanMatch = booleanPattern.exec(source);
  }
  return attributes;
}

function mergeRef(
  refs: Record<string, AgentBrowserRef>,
  ref: string,
  patch: Partial<AgentBrowserRef>,
): void {
  const existing = refs[ref] ?? {};
  const attributes = {
    ...(existing.attributes ?? {}),
    ...(patch.attributes ?? {}),
  };
  refs[ref] = {
    ...existing,
    ...patch,
    ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
  };
}

function parseRefsFromText(snapshot: string): Record<string, AgentBrowserRef> {
  const refs: Record<string, AgentBrowserRef> = {};

  const atPattern = /@(e\d+)\s+\[([^\]]+)\](?:\s+"((?:[^"\\]|\\.)*)")?([^\n]*)/g;
  let atMatch: RegExpExecArray | null = atPattern.exec(snapshot);
  while (atMatch) {
    const ref = atMatch[1];
    if (ref) {
      const role = normalizeRoleText(atMatch[2]);
      const name = atMatch[3] !== undefined ? unescapeQuoted(atMatch[3]) : undefined;
      mergeRef(refs, ref, {
        ...(role ? { role } : {}),
        ...(name !== undefined ? { name } : {}),
        attributes: parseHintAttributes(atMatch[4] ?? ""),
      });
    }
    atMatch = atPattern.exec(snapshot);
  }

  const roleFirstPattern =
    /^(?:\s*[-*]\s*)?([a-zA-Z][a-zA-Z0-9_-]*)\s+"((?:[^"\\]|\\.)*)"\s+\[ref=(e\d+)\]([^\n]*)$/gm;
  let roleFirst: RegExpExecArray | null = roleFirstPattern.exec(snapshot);
  while (roleFirst) {
    const ref = roleFirst[3];
    if (ref) {
      const role = normalizeRoleText(roleFirst[1]);
      mergeRef(refs, ref, {
        ...(role ? { role } : {}),
        name: unescapeQuoted(roleFirst[2] ?? ""),
        attributes: parseHintAttributes(roleFirst[4] ?? ""),
      });
    }
    roleFirst = roleFirstPattern.exec(snapshot);
  }

  const refFirstPattern =
    /^(?:\s*[-*]\s*)?\[ref=(e\d+)\]\s*(?:([a-zA-Z][a-zA-Z0-9_-]*)\s*)?(?:"((?:[^"\\]|\\.)*)")?([^\n]*)$/gm;
  let refFirst: RegExpExecArray | null = refFirstPattern.exec(snapshot);
  while (refFirst) {
    const ref = refFirst[1];
    if (ref) {
      const role = normalizeRoleText(refFirst[2]);
      const name = refFirst[3] !== undefined ? unescapeQuoted(refFirst[3]) : undefined;
      mergeRef(refs, ref, {
        ...(role ? { role } : {}),
        ...(name !== undefined ? { name } : {}),
        attributes: parseHintAttributes(refFirst[4] ?? ""),
      });
    }
    refFirst = refFirstPattern.exec(snapshot);
  }

  const hintPattern = /\[ref=(e\d+)\][^\n]*?hint="([^"]*)"/g;
  let hintMatch: RegExpExecArray | null = hintPattern.exec(snapshot);
  while (hintMatch) {
    const ref = hintMatch[1];
    if (ref) {
      mergeRef(refs, ref, { attributes: parseHintAttributes(hintMatch[2] ?? "") });
    }
    hintMatch = hintPattern.exec(snapshot);
  }
  return refs;
}

function parseSnapshotHeader(snapshot: string): { url?: string; title?: string } {
  const title = /^Page:\s*(.+)$/m.exec(snapshot)?.[1]?.trim();
  const url = /^URL:\s*(.+)$/m.exec(snapshot)?.[1]?.trim();
  return { title, url };
}

function tagFromRole(role: string): string {
  switch (role) {
    case "button":
      return "button";
    case "link":
      return "a";
    case "textbox":
    case "searchbox":
      return "input";
    case "combobox":
      return "select";
    case "option":
      return "option";
    default:
      return "div";
  }
}

function collapseText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeRoleText(role: string | undefined): string {
  return (role ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
}

function detectLocale(text: string): Locale | undefined {
  if (text.length === 0) {
    return undefined;
  }
  const hasZh = /[\u3400-\u9FFF]/.test(text);
  const hasEn = /[A-Za-z]/.test(text);
  if (hasZh && hasEn) {
    return "mixed";
  }
  if (hasZh) {
    return "zh";
  }
  if (hasEn) {
    return "en";
  }
  return undefined;
}
