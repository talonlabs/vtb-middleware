import {
  SCHEMA_VERSION,
  parseDOMSnapshot,
  type DOMSnapshot,
  type InteractiveElement,
} from "@talonlabs/protocol";
import { collectLabelMap, computeAccessibleName } from "./accessible-name.js";
import { annotateDuplicateNames } from "./duplicate-names.js";
import { stableFingerprint } from "./hash.js";
import { detectLocale } from "./language.js";
import { implicitRoleFromDom, isInteractiveRole, normalizeRole } from "./roles.js";
import type { ExtractionOptions, RawAxNode, RawCaptureInput, RawDomNode } from "./types.js";
import {
  isDisabledNode,
  isHiddenByAttributes,
  isOffscreenBox,
  resolveBoundingBox,
} from "./visibility.js";

const CONTAINER_TAGS: Record<string, true> = {
  dialog: true,
  form: true,
  section: true,
  article: true,
  nav: true,
  main: true,
  table: true,
  tbody: true,
  thead: true,
  tfoot: true,
  tr: true,
  li: true,
  menu: true,
};

const CONTAINER_ROLES: Record<string, true> = {
  dialog: true,
  alertdialog: true,
  tabpanel: true,
  tablist: true,
  menu: true,
  menubar: true,
  listbox: true,
  table: true,
  grid: true,
  tree: true,
  region: true,
  form: true,
  navigation: true,
  main: true,
  row: true,
};

function axDisabled(ax: RawAxNode | undefined): boolean {
  if (!ax?.properties) {
    return false;
  }
  const value = ax.properties.disabled ?? ax.properties["aria-disabled"];
  return value === true || value === "true";
}

function axHidden(ax: RawAxNode | undefined): boolean {
  if (!ax) {
    return false;
  }
  if (ax.ignored === true) {
    return true;
  }
  const hidden = ax.properties?.hidden ?? ax.properties?.invisible;
  return hidden === true || hidden === "true";
}

function sanitizePathPart(value: string): string {
  return value.replace(/\s+/g, "_").replace(/\//g, "_").slice(0, 80);
}

function stringifyAttributes(attributes: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!attributes) {
    return result;
  }
  for (const [key, value] of Object.entries(attributes)) {
    result[key] = String(value);
  }
  return result;
}

function indexAxNodes(axNodes: readonly RawAxNode[]): {
  byDomId: Map<string, RawAxNode>;
  byNodeId: Map<string, RawAxNode>;
} {
  const byDomId = new Map<string, RawAxNode>();
  const byNodeId = new Map<string, RawAxNode>();
  let hasParentLinks = false;
  for (const ax of axNodes) {
    if (ax.parentId) {
      hasParentLinks = true;
      break;
    }
  }
  for (const ax of axNodes) {
    const role = normalizeRole(ax.role);
    const relevant =
      isInteractiveRole(role) ||
      (role.length > 0 && role !== "generic" && role !== "none") ||
      ax.ignored === true ||
      ax.parentId != null ||
      (ax.properties !== undefined && Object.keys(ax.properties).length > 0);
    if (!relevant) {
      continue;
    }
    if (hasParentLinks) {
      byNodeId.set(ax.nodeId, ax);
    }
    if (ax.backendDomNodeId) {
      byDomId.set(ax.backendDomNodeId, ax);
    } else {
      byDomId.set(ax.nodeId, ax);
    }
  }
  return { byDomId, byNodeId };
}

function uniqueElementId(preferred: string, used: Set<string>): string {
  if (!used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  let suffix = 2;
  let candidate = `${preferred}_${suffix}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${preferred}_${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

function uniqueFingerprint(preferred: string, used: Set<string>): string {
  if (!used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  let suffix = 2;
  let candidate = `${preferred}_${suffix}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `${preferred}_${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

export function extractSnapshot(
  input: RawCaptureInput,
  options: ExtractionOptions = {},
): DOMSnapshot {
  const includeDisabled = options.includeDisabled === true;
  const includeInvisible = options.includeInvisible === true;
  const axNodes = input.axNodes ?? [];
  const { byDomId, byNodeId: axByNodeId } = indexAxNodes(axNodes);

  const nodesById = new Map<string, RawDomNode>();
  const nodesByHtmlId = new Map<string, RawDomNode>();
  const childrenByParentId = new Map<string, RawDomNode[]>();
  const labelNodes: RawDomNode[] = [];
  const siblingCounters = new Map<string, number>();
  const siblingIndexByNodeId = new Map<string, number>();
  for (const node of input.domNodes) {
    nodesById.set(node.nodeId, node);
    const htmlId = node.attributes?.id;
    if (htmlId && !nodesByHtmlId.has(htmlId)) {
      nodesByHtmlId.set(htmlId, node);
    }
    if (node.parentId) {
      const siblings = childrenByParentId.get(node.parentId);
      if (siblings) {
        siblings.push(node);
      } else {
        childrenByParentId.set(node.parentId, [node]);
      }
    }
    if (node.tagName.toLowerCase() === "label") {
      labelNodes.push(node);
    }
    const siblingKey = `${node.parentId ?? ""}\u0000${node.tagName}`;
    const index = siblingCounters.get(siblingKey) ?? 0;
    siblingIndexByNodeId.set(node.nodeId, index);
    siblingCounters.set(siblingKey, index + 1);
  }
  const textCache = new Map<string, string>();
  const labelsByControlId =
    labelNodes.length > 0
      ? collectLabelMap(labelNodes, childrenByParentId, textCache)
      : new Map<string, string>();

  const axStateCache = new Map<string, { hidden: boolean; disabled: boolean }>();
  const emptyState = { hidden: false, disabled: false };
  function axNodeState(ax: RawAxNode | undefined): { hidden: boolean; disabled: boolean } {
    if (!ax) {
      return emptyState;
    }
    const cached = axStateCache.get(ax.nodeId);
    if (cached !== undefined) {
      return cached;
    }
    const chain: RawAxNode[] = [];
    let current: RawAxNode | undefined = ax;
    let inheritedHidden = false;
    let inheritedDisabled = false;
    let guard = 0;
    while (current && guard < 64) {
      guard += 1;
      const known = axStateCache.get(current.nodeId);
      if (known !== undefined) {
        inheritedHidden = known.hidden;
        inheritedDisabled = known.disabled;
        break;
      }
      chain.push(current);
      current = current.parentId ? axByNodeId.get(current.parentId) : undefined;
    }
    let state = { hidden: inheritedHidden, disabled: inheritedDisabled };
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const item = chain[index]!;
      state = {
        hidden: state.hidden || axHidden(item),
        disabled: state.disabled || axDisabled(item),
      };
      axStateCache.set(item.nodeId, state);
    }
    return state;
  }

  const nodeStateCache = new Map<string, { hidden: boolean; disabled: boolean }>();

  function nodeState(node: RawDomNode): { hidden: boolean; disabled: boolean } {
    const cached = nodeStateCache.get(node.nodeId);
    if (cached !== undefined) {
      return cached;
    }
    const chain: RawDomNode[] = [];
    let current: RawDomNode | undefined = node;
    let inheritedHidden = false;
    let inheritedDisabled = false;
    let guard = 0;
    while (current && guard < 256) {
      guard += 1;
      const known = nodeStateCache.get(current.nodeId);
      if (known !== undefined) {
        inheritedHidden = known.hidden;
        inheritedDisabled = known.disabled;
        break;
      }
      chain.push(current);
      current = current.parentId ? nodesById.get(current.parentId) : undefined;
    }
    let state = { hidden: inheritedHidden, disabled: inheritedDisabled };
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const item = chain[index]!;
      const axState = axNodeState(byDomId.get(item.nodeId));
      state = {
        hidden:
          state.hidden ||
          item.visible === false ||
          isHiddenByAttributes(item) ||
          axState.hidden,
        disabled: state.disabled || isDisabledNode(item) || axState.disabled,
      };
      nodeStateCache.set(item.nodeId, state);
    }
    return state;
  }

  const pathCache = new Map<string, string>();
  function nodeSegment(node: RawDomNode): string {
    const tag = node.tagName.toLowerCase();
    const id = node.attributes?.id?.trim();
    if (id) {
      return `${tag}#${sanitizePathPart(id)}`;
    }
    const testId = node.attributes?.["data-testid"]?.trim();
    if (testId) {
      return `${tag}[testid=${sanitizePathPart(testId)}]`;
    }
    const row =
      node.attributes?.["data-row-index"] ??
      node.attributes?.["aria-rowindex"] ??
      node.attributes?.["data-row"];
    if (row !== undefined && row.trim().length > 0) {
      return `${tag}[row=${sanitizePathPart(row)}]`;
    }
    return `${tag}:${siblingIndexByNodeId.get(node.nodeId) ?? 0}`;
  }
  function pathFor(node: RawDomNode): string {
    const cached = pathCache.get(node.nodeId);
    if (cached !== undefined) {
      return cached;
    }
    const chain: RawDomNode[] = [];
    let current: RawDomNode | undefined = node;
    let base = "";
    let guard = 0;
    while (current && guard < 256) {
      guard += 1;
      const known = pathCache.get(current.nodeId);
      if (known !== undefined) {
        base = known;
        break;
      }
      chain.push(current);
      current = current.parentId ? nodesById.get(current.parentId) : undefined;
    }
    let path = base;
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const item = chain[index]!;
      const segment = nodeSegment(item);
      path = path.length > 0 ? `${path}/${segment}` : segment;
      pathCache.set(item.nodeId, path);
    }
    return path;
  }
  function containerHintsFor(node: RawDomNode): string[] {
    const hints: string[] = [];
    let current = node.parentId ? nodesById.get(node.parentId) : undefined;
    let guard = 0;
    while (current && guard < 256 && hints.length < 4) {
      guard += 1;
      const tag = current.tagName.toLowerCase();
      const role = normalizeRole(current.attributes?.role);
      if (CONTAINER_TAGS[tag] === true || CONTAINER_ROLES[role] === true) {
        const segment = nodeSegment(current);
        const label =
          current.attributes?.["data-row-label"] ??
          current.attributes?.["aria-label"] ??
          "";
        const normalizedLabel = label.replace(/\s+/g, " ").trim().slice(0, 48);
        hints.push(
          normalizedLabel.length > 0
            ? `container:${segment}:${normalizedLabel}`
            : `container:${segment}`,
        );
      }
      current = current.parentId ? nodesById.get(current.parentId) : undefined;
    }
    return hints;
  }

  const usedIds = new Set<string>();
  const usedFingerprints = new Set<string>();
  const extracted: InteractiveElement[] = [];
  const domByExtractedIndex: RawDomNode[] = [];
  const emptyAttributes: Record<string, string> = {};

  for (const dom of input.domNodes) {
    const ax = byDomId.get(dom.nodeId);
    const roleFromAx = ax ? normalizeRole(ax.role) : "";
    const roleFromDom = implicitRoleFromDom(
      dom.tagName,
      dom.attributes ?? emptyAttributes,
    );
    const role =
      roleFromAx && roleFromAx !== "none" && roleFromAx !== "generic"
        ? roleFromAx
        : roleFromDom;

    if (!role || !isInteractiveRole(role)) {
      continue;
    }

    const attributes = stringifyAttributes(dom.attributes);
    const boundingBox = resolveBoundingBox(dom);
    const state = nodeState(dom);
    const visible =
      !state.hidden &&
      (dom.boundingBox
        ? boundingBox.width > 0 &&
          boundingBox.height > 0 &&
          !isOffscreenBox(boundingBox)
        : true);
    if (!visible && !includeInvisible) {
      continue;
    }

    const enabled = !state.disabled;
    if (!enabled && !includeDisabled) {
      continue;
    }

    const axName = ax?.name ? ax.name.replace(/\s+/g, " ").trim() : "";
    const accessibleName =
      axName.length > 0
        ? axName
        : computeAccessibleName({
            dom,
            ax,
            nodesById,
            nodesByHtmlId,
            labelsByControlId,
            childrenByParentId,
            textCache,
          });
    const rawText =
      dom.text && dom.text.trim().length > 0
        ? dom.text
        : (ax?.value ?? dom.text ?? "");
    const text = rawText.replace(/\s+/g, " ").trim();
    const path = pathFor(dom);
    const nth = siblingIndexByNodeId.get(dom.nodeId) ?? 0;
    const preferredId = attributes.id ? `el_${attributes.id}` : `el_${dom.nodeId}`;
    const elementId = uniqueElementId(preferredId, usedIds);
    const fingerprint = uniqueFingerprint(
      stableFingerprint([
        role,
        dom.tagName.toLowerCase(),
        attributes.id ?? "",
        attributes.name ?? "",
        accessibleName,
        path,
        String(nth),
        dom.nodeId,
      ]),
      usedFingerprints,
    );

    const nameLocale = detectLocale(accessibleName);
    const textLocale = detectLocale(text);
    const languageHints =
      nameLocale || textLocale
        ? {
            ...(nameLocale ? { accessibleNameLocale: nameLocale } : {}),
            ...(textLocale ? { textLocale } : {}),
          }
        : undefined;

    domByExtractedIndex.push(dom);
    extracted.push({
      elementId,
      fingerprint,
      role,
      accessibleName,
      text,
      tagName: dom.tagName.toLowerCase(),
      attributes,
      boundingBox,
      visible,
      enabled,
      focused: dom.focused === true || ax?.properties?.focused === true,
      duplicateName: {
        ambiguous: false,
        duplicateCount: accessibleName.length > 0 ? 1 : 0,
        sharedAccessibleName: null,
        disambiguationKeys: [],
      },
      ...(languageHints ? { languageHints } : {}),
    });
  }

  const nameCounts = new Map<string, number>();
  for (const element of extracted) {
    if (element.accessibleName.length > 0) {
      nameCounts.set(
        element.accessibleName,
        (nameCounts.get(element.accessibleName) ?? 0) + 1,
      );
    }
  }
  const contextByElementId = new Map<string, string[]>();
  for (let index = 0; index < extracted.length; index += 1) {
    const element = extracted[index]!;
    if ((nameCounts.get(element.accessibleName) ?? 0) < 2) {
      continue;
    }
    const dom = domByExtractedIndex[index]!;
    contextByElementId.set(element.elementId, [
      `path:${pathFor(dom)}`,
      ...containerHintsFor(dom),
    ]);
  }

  const snapshot: DOMSnapshot = {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: input.snapshotId,
    sessionId: input.sessionId,
    url: input.url,
    title: input.title,
    capturedAt: input.capturedAt,
    viewport: input.viewport,
    elements: annotateDuplicateNames(extracted, contextByElementId),
    ...(input.pageLanguage ? { pageLanguage: input.pageLanguage } : {}),
  };

  return parseDOMSnapshot(snapshot);
}

export function normalizeSnapshot(
  input: RawCaptureInput,
  options?: ExtractionOptions,
): DOMSnapshot {
  return extractSnapshot(input, options);
}
