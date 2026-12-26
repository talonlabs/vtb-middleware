import type { RawAxNode, RawDomNode } from "./types.js";

const CONTROL_TAGS: Record<string, true> = {
  input: true,
  select: true,
  textarea: true,
  button: true,
};

const TEXT_ENTRY_ROLES: Record<string, true> = {
  textbox: true,
  searchbox: true,
  combobox: true,
};

const NON_TEXT_INPUT_TYPES: Record<string, true> = {
  button: true,
  submit: true,
  reset: true,
  checkbox: true,
  radio: true,
  hidden: true,
  image: true,
  file: true,
  range: true,
  color: true,
};

export interface AccessibleNameOptions {
  dom: RawDomNode;
  ax?: RawAxNode;
  nodesById: Map<string, RawDomNode>;
  nodesByHtmlId: Map<string, RawDomNode>;
  labelsByControlId: Map<string, string>;
  childrenByParentId?: Map<string, RawDomNode[]>;
  textCache?: Map<string, string>;
}

interface NameContext {
  nodesById: Map<string, RawDomNode>;
  nodesByHtmlId: Map<string, RawDomNode>;
  childrenByParentId: Map<string, RawDomNode[]>;
  textCache: Map<string, string>;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function attr(node: RawDomNode, name: string): string | undefined {
  const value = node.attributes?.[name];
  if (value === undefined) {
    return undefined;
  }
  const collapsed = collapse(value);
  return collapsed.length > 0 ? collapsed : undefined;
}

function pushUnique(parts: string[], value: string | undefined): void {
  if (!value) {
    return;
  }
  const collapsed = collapse(value);
  if (collapsed.length > 0 && !parts.includes(collapsed)) {
    parts.push(collapsed);
  }
}

export function buildChildrenIndex(
  nodes: readonly RawDomNode[],
): Map<string, RawDomNode[]> {
  const children = new Map<string, RawDomNode[]>();
  for (const node of nodes) {
    if (!node.parentId) {
      continue;
    }
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }
  return children;
}

function nodeText(
  node: RawDomNode,
  childrenByParentId: Map<string, RawDomNode[]>,
  cache: Map<string, string>,
  skipControlTags: boolean,
  visiting: Set<string> = new Set(),
): string {
  const cacheKey = `${node.nodeId}\u0000${skipControlTags ? "1" : "0"}`;
  const cached = cache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  if (visiting.has(node.nodeId)) {
    return "";
  }
  visiting.add(node.nodeId);
  try {
    const ownText = collapse(node.text ?? "");
    const childParts: string[] = [];
    for (const child of childrenByParentId.get(node.nodeId) ?? []) {
      if (skipControlTags && CONTROL_TAGS[child.tagName.toLowerCase()] === true) {
        continue;
      }
      const value = nodeText(child, childrenByParentId, cache, skipControlTags, visiting);
      if (value.length > 0) {
        childParts.push(value);
      }
    }
    const childText = collapse(childParts.join(" "));
    let combined = ownText;
    if (childText.length > 0) {
      if (ownText.length === 0 || ownText === childText || ownText.includes(childText)) {
        combined = ownText.length >= childText.length ? ownText : childText;
      } else if (childText.includes(ownText)) {
        combined = childText;
      } else {
        combined = collapse(`${ownText} ${childText}`);
      }
    }
    cache.set(cacheKey, combined);
    return combined;
  } finally {
    visiting.delete(node.nodeId);
  }
}

function labelText(
  label: RawDomNode,
  childrenByParentId: Map<string, RawDomNode[]>,
  textCache: Map<string, string>,
): string {
  const ariaLabel = attr(label, "aria-label");
  if (ariaLabel) {
    return ariaLabel;
  }
  return nodeText(label, childrenByParentId, textCache, true);
}

function textAlternativeFor(
  node: RawDomNode,
  context: NameContext,
  visited: Set<string>,
  depth: number,
): string {
  if (visited.has(node.nodeId) || depth > 4) {
    return "";
  }
  visited.add(node.nodeId);
  try {
    const ariaLabel = attr(node, "aria-label");
    if (ariaLabel) {
      return ariaLabel;
    }
    const labelledBy = attr(node, "aria-labelledby");
    if (labelledBy) {
      const labelled = resolveIdRefs(labelledBy, context, visited, depth + 1);
      if (labelled.length > 0) {
        return labelled;
      }
    }
    const text = nodeText(node, context.childrenByParentId, context.textCache, false);
    if (text.length > 0) {
      return text;
    }
    return attr(node, "alt") ?? attr(node, "title") ?? attr(node, "value") ?? "";
  } finally {
    visited.delete(node.nodeId);
  }
}

function resolveIdRefs(
  idList: string | undefined,
  context: NameContext,
  visited: Set<string> = new Set(),
  depth = 0,
): string {
  if (!idList) {
    return "";
  }
  const parts: string[] = [];
  const seenIds = new Set<string>();
  for (const rawId of idList.split(/\s+/)) {
    const id = rawId.trim();
    if (id.length === 0 || seenIds.has(id)) {
      continue;
    }
    seenIds.add(id);
    const referenced = context.nodesByHtmlId.get(id) ?? context.nodesById.get(id);
    if (!referenced) {
      continue;
    }
    pushUnique(parts, textAlternativeFor(referenced, context, visited, depth));
  }
  return parts.join(" ");
}

export function resolveLabelledBy(
  node: RawDomNode,
  nodesById: Map<string, RawDomNode>,
  nodesByHtmlId: Map<string, RawDomNode>,
): string | undefined {
  const labelledBy = attr(node, "aria-labelledby");
  if (!labelledBy) {
    return undefined;
  }
  const context: NameContext = {
    nodesById,
    nodesByHtmlId,
    childrenByParentId: buildChildrenIndex(Array.from(nodesById.values())),
    textCache: new Map<string, string>(),
  };
  const resolved = resolveIdRefs(labelledBy, context);
  return resolved.length > 0 ? resolved : undefined;
}

function explicitLabelParts(
  dom: RawDomNode,
  context: NameContext,
  labelsByControlId: Map<string, string>,
): string[] {
  const parts: string[] = [];
  const htmlId = attr(dom, "id");
  if (htmlId) {
    pushUnique(parts, labelsByControlId.get(htmlId));
  }
  const guard = new Set<string>();
  let current = dom.parentId ? context.nodesById.get(dom.parentId) : undefined;
  while (current && !guard.has(current.nodeId)) {
    guard.add(current.nodeId);
    if (current.tagName.toLowerCase() === "label") {
      pushUnique(
        parts,
        labelText(current, context.childrenByParentId, context.textCache),
      );
    }
    current = current.parentId ? context.nodesById.get(current.parentId) : undefined;
  }
  return parts;
}

export function computeAccessibleName(options: AccessibleNameOptions): string {
  const { dom, ax, nodesById, nodesByHtmlId, labelsByControlId } = options;
  const axName = collapse(ax?.name ?? "");
  if (axName.length > 0) {
    return axName;
  }

  const context: NameContext = {
    nodesById,
    nodesByHtmlId,
    childrenByParentId:
      options.childrenByParentId ?? buildChildrenIndex(Array.from(nodesById.values())),
    textCache: options.textCache ?? new Map<string, string>(),
  };

  const labelledBy = resolveIdRefs(attr(dom, "aria-labelledby"), context);
  if (labelledBy.length > 0) {
    return labelledBy;
  }

  const ariaLabel = attr(dom, "aria-label");
  if (ariaLabel) {
    return ariaLabel;
  }

  const labelParts = explicitLabelParts(dom, context, labelsByControlId);
  if (labelParts.length > 0) {
    return labelParts.join(" ");
  }

  const tag = dom.tagName.toLowerCase();
  const type = (dom.attributes?.type ?? "").trim().toLowerCase();
  if (
    tag === "input" &&
    (type === "submit" || type === "button" || type === "reset" || type === "image")
  ) {
    const value = attr(dom, "value");
    if (value) {
      return value;
    }
  }

  const explicitRole = (dom.attributes?.role ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
  const isPlaceholderTarget =
    (tag === "input" && NON_TEXT_INPUT_TYPES[type] !== true) ||
    tag === "textarea" ||
    TEXT_ENTRY_ROLES[explicitRole] === true;
  if (isPlaceholderTarget) {
    const placeholder = attr(dom, "placeholder");
    if (placeholder) {
      return placeholder;
    }
  }

  const alt = attr(dom, "alt");
  if (alt && (tag === "img" || tag === "area" || (tag === "input" && type === "image"))) {
    return alt;
  }

  if (tag !== "input" && tag !== "select" && tag !== "textarea") {
    const text = nodeText(dom, context.childrenByParentId, context.textCache, false);
    if (text.length > 0) {
      return text;
    }
  }

  const title = attr(dom, "title");
  if (title) {
    return title;
  }

  if (tag === "option" || (tag === "input" && (type === "submit" || type === "button" || type === "reset"))) {
    const value = attr(dom, "value");
    if (value) {
      return value;
    }
  }

  const describedBy = resolveIdRefs(attr(dom, "aria-describedby"), context);
  if (describedBy.length > 0) {
    return describedBy;
  }
  const ariaDescription = attr(dom, "aria-description");
  if (ariaDescription) {
    return ariaDescription;
  }

  return "";
}

export function collectLabelMap(
  nodes: readonly RawDomNode[],
  childrenByParentId?: Map<string, RawDomNode[]>,
  textCache: Map<string, string> = new Map<string, string>(),
): Map<string, string> {
  const children = childrenByParentId ?? buildChildrenIndex(nodes);
  const partsByFor = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.tagName.toLowerCase() !== "label") {
      continue;
    }
    const htmlFor = attr(node, "for") ?? attr(node, "htmlFor") ?? attr(node, "htmlfor");
    if (!htmlFor) {
      continue;
    }
    const text = labelText(node, children, textCache);
    const existing = partsByFor.get(htmlFor) ?? [];
    pushUnique(existing, text);
    partsByFor.set(htmlFor, existing);
  }
  const labels = new Map<string, string>();
  for (const [htmlFor, parts] of partsByFor) {
    if (parts.length > 0) {
      labels.set(htmlFor, parts.join(" "));
    }
  }
  return labels;
}
