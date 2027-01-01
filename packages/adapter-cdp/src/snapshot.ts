import {
  SCHEMA_VERSION,
  type DOMSnapshot,
  type InteractiveElement,
  type Locale,
} from "@talonlabs/protocol";

export interface ExtractedElement {
  elementId: string;
  handleId: string;
  role: string;
  accessibleName: string;
  text: string;
  tagName: string;
  attributes: Record<string, string>;
  boundingBox: { x: number; y: number; width: number; height: number };
  visible: boolean;
  enabled: boolean;
  focused: boolean;
  selector: string;
  href?: string;
  landmark?: "header" | "nav" | "main" | "aside" | "footer";
}

export interface ExtractedCdpPage {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  pageLanguage?: "en" | "zh" | "mixed" | "unknown";
  elements: ExtractedElement[];
}

export interface ResolvedCdpTarget {
  fingerprint: string;
  handleId: string;
  selector: string;
  role: string;
  accessibleName: string;
  tagName: string;
  visible: boolean;
  enabled: boolean;
  stableKey?: string;
  collapsed?: boolean;
  disclosureSelector?: string;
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

export function fingerprintFor(element: ExtractedElement, index: number, used: Set<string>): string {
  const id = element.attributes.id?.trim();
  if (id) {
    const candidate = `fp_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  if (element.elementId) {
    const candidate = element.elementId.startsWith("fp_")
      ? element.elementId
      : `fp_${element.elementId.replace(/[^a-zA-Z0-9]+/g, "_")}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  let suffix = index;
  let candidate = `fp_${sanitize(element.role)}_${suffix}`;
  while (used.has(candidate)) {
    suffix += 1;
    candidate = `fp_${sanitize(element.role)}_${suffix}`;
  }
  return candidate;
}

function duplicateKeysFor(
  element: ExtractedElement,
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
  keys.push(`selector:${element.selector}`);
  keys.push(`fingerprint:${fingerprint}`);
  keys.push(`role:${element.role}`);
  keys.push(
    `bbox:${Math.round(element.boundingBox.x)},${Math.round(element.boundingBox.y)}`,
  );
  if (element.focused) {
    keys.push("focused");
  }
  if (element.href) {
    keys.push(`href:${element.href}`);
  }
  if (element.landmark) {
    keys.push(`landmark:${element.landmark}`);
  }
  if (element.attributes["data-row-label"]) {
    keys.push(`row:${element.attributes["data-row-label"]}`);
  }
  return [...new Set(keys)];
}

export function buildSnapshot(input: {
  sessionId: string;
  snapshotId: string;
  page: ExtractedCdpPage;
}): { snapshot: DOMSnapshot; targets: Map<string, ResolvedCdpTarget> } {
  const used = new Set<string>();
  const resolved: Array<ExtractedElement & { fingerprint: string }> = input.page.elements.map(
    (element, index) => {
      const fingerprint = fingerprintFor(element, index, used);
      used.add(fingerprint);
      return { ...element, fingerprint };
    },
  );

  const nameCounts = new Map<string, number>();
  for (const element of resolved) {
    if (element.accessibleName.length > 0) {
      nameCounts.set(element.accessibleName, (nameCounts.get(element.accessibleName) ?? 0) + 1);
    }
  }

  const targets = new Map<string, ResolvedCdpTarget>();
  const elements: InteractiveElement[] = resolved.map((element) => {
    const duplicateCount = nameCounts.get(element.accessibleName) ?? 0;
    const ambiguous = duplicateCount > 1;
    targets.set(element.fingerprint, {
      fingerprint: element.fingerprint,
      handleId: element.handleId,
      selector: element.selector,
      role: element.role,
      accessibleName: element.accessibleName,
      tagName: element.tagName,
      visible: element.visible,
      enabled: element.enabled,
      ...(stableIdentityKey(element.attributes)
        ? { stableKey: stableIdentityKey(element.attributes) }
        : {}),
      ...(element.attributes["data-vtb-collapsed"] === "true" ? { collapsed: true } : {}),
      ...(element.attributes["data-vtb-disclosure"]
        ? { disclosureSelector: element.attributes["data-vtb-disclosure"] }
        : {}),
    });
    return {
      elementId: element.elementId || element.fingerprint,
      fingerprint: element.fingerprint,
      role: element.role || "generic",
      accessibleName: element.accessibleName,
      text: element.text,
      tagName: element.tagName || "div",
      attributes: { ...element.attributes },
      boundingBox: { ...element.boundingBox },
      visible: element.visible,
      enabled: element.enabled,
      focused: element.focused,
      ...(element.href ? { href: element.href } : {}),
      ...(element.landmark ? { landmark: element.landmark } : {}),
      duplicateName: {
        ambiguous,
        duplicateCount: Math.max(duplicateCount, 1),
        sharedAccessibleName: ambiguous ? element.accessibleName : null,
        disambiguationKeys: ambiguous
          ? duplicateKeysFor(element, element.fingerprint)
          : [],
      },
      languageHints: {
        accessibleNameLocale: detectLocale(element.accessibleName),
        textLocale: detectLocale(element.text),
      },
    };
  });

  const snapshot: DOMSnapshot = {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: input.snapshotId,
    sessionId: input.sessionId,
    url: input.page.url || "about:blank",
    title: input.page.title,
    capturedAt: new Date().toISOString(),
    viewport: {
      width: Math.max(1, input.page.viewport.width),
      height: Math.max(1, input.page.viewport.height),
    },
    pageLanguage: input.page.pageLanguage ?? "unknown",
    elements,
  };

  return { snapshot, targets };
}

export function detectLocale(text: string): Locale | undefined {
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

function sanitize(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned : "element";
}

export const EXTRACT_INTERACTIVE_ELEMENTS_CDP = ({
  includeHidden,
}: {
  includeHidden: boolean;
}): ExtractedCdpPage => {
  const interactiveRoles: Record<string, true> = {
    button: true,
    link: true,
    textbox: true,
    searchbox: true,
    checkbox: true,
    radio: true,
    switch: true,
    combobox: true,
    listbox: true,
    option: true,
    menuitem: true,
    menuitemcheckbox: true,
    menuitemradio: true,
    tab: true,
    slider: true,
    spinbutton: true,
    treeitem: true,
    gridcell: true,
    row: true,
    scrollbar: true,
  };
  const controlTags: Record<string, true> = {
    input: true,
    select: true,
    textarea: true,
    button: true,
  };

  const collapse = (value: string | null | undefined): string =>
    (value ?? "").replace(/\s+/g, " ").trim();

  const escapeIdentifier = (value: string): string => {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
      return CSS.escape(value);
    }
    return value.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
  };
  const escapeAttribute = (value: string): string => value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  const parentOrHost = (element: Element): Element | null => {
    if (element.parentElement) {
      return element.parentElement;
    }
    const root = element.getRootNode();
    if (root instanceof ShadowRoot) {
      return root.host;
    }
    return null;
  };

  const composedContains = (ancestor: Element, node: Element): boolean => {
    let current: Element | null = node;
    while (current) {
      if (current === ancestor) {
        return true;
      }
      current = parentOrHost(current);
    }
    return false;
  };

  const walkRoots = (root: Document | ShadowRoot, visit: (scope: Document | ShadowRoot) => void): void => {
    visit(root);
    for (const node of Array.from(root.querySelectorAll("*"))) {
      if (node.shadowRoot) {
        walkRoots(node.shadowRoot, visit);
      }
    }
  };

  const queryAllDeep = (selector: string): HTMLElement[] => {
    const found: HTMLElement[] = [];
    walkRoots(document, (scope) => {
      found.push(...(Array.from(scope.querySelectorAll(selector)) as HTMLElement[]));
    });
    return found;
  };

  const getByIdDeep = (id: string): Element | null => {
    const light = document.getElementById(id);
    if (light) {
      return light;
    }
    for (const node of queryAllDeep("[id]")) {
      if (node.id === id) {
        return node;
      }
    }
    return null;
  };

  const isVisibleModal = (element: HTMLElement): boolean => {
    if (element.hasAttribute("hidden") || element.hasAttribute("inert")) {
      return false;
    }
    const ariaHidden = (element.getAttribute("aria-hidden") ?? "").trim().toLowerCase();
    if (ariaHidden === "true") {
      return false;
    }
    if (hasHiddenAncestor(element)) {
      return false;
    }
    const style = window.getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
      return false;
    }
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const isActiveModalCandidate = (element: HTMLElement): boolean => {
    if (!isVisibleModal(element)) {
      return false;
    }
    const ariaModal = (element.getAttribute("aria-modal") ?? "").trim().toLowerCase();
    const nativeOpenDialog =
      element.tagName.toLowerCase() === "dialog" && element.hasAttribute("open");
    if (ariaModal === "false") {
      return nativeOpenDialog;
    }
    if (nativeOpenDialog || ariaModal === "true") {
      return true;
    }
    const role = (element.getAttribute("role") ?? "").trim().toLowerCase().split(/\s+/)[0];
    return role === "dialog";
  };

  const findActiveModal = (): HTMLElement | null => {
    const candidates = queryAllDeep('[role="dialog"], [aria-modal="true"], dialog[open]').filter(
      isActiveModalCandidate,
    );
    if (candidates.length === 0) {
      return null;
    }
    return candidates[candidates.length - 1] ?? null;
  };

  const hasHiddenAncestor = (element: Element): boolean => {
    let current: Element | null = element;
    while (current) {
      if (current.hasAttribute("hidden") || current.hasAttribute("inert")) {
        return true;
      }
      const ariaHidden = current.getAttribute("aria-hidden");
      if (ariaHidden && ariaHidden.trim().toLowerCase() === "true") {
        return true;
      }
      current = parentOrHost(current);
    }
    return false;
  };

  const isDisabled = (element: HTMLElement, attributes: Record<string, string>): boolean => {
    if (attributes.disabled !== undefined) {
      return true;
    }
    if ((element as HTMLInputElement).disabled === true) {
      return true;
    }
    if ((attributes["aria-disabled"] ?? "").trim().toLowerCase() === "true") {
      return true;
    }
    if (attributes.inert !== undefined) {
      return true;
    }
    let current: Element | null = parentOrHost(element);
    while (current) {
      if (current.hasAttribute("inert")) {
        return true;
      }
      const ariaDisabled = current.getAttribute("aria-disabled");
      if (ariaDisabled && ariaDisabled.trim().toLowerCase() === "true") {
        return true;
      }
      if (current.tagName.toLowerCase() === "fieldset" && current.hasAttribute("disabled")) {
        return true;
      }
      current = parentOrHost(current);
    }
    return false;
  };

  const isOffscreen = (
    element: HTMLElement,
    rect: DOMRect,
    style: CSSStyleDeclaration,
  ): boolean => {
    if (rect.width <= 0 || rect.height <= 0) {
      return true;
    }
    // Parked off-canvas widgets are absolutely/fixed positioned far outside the
    // viewport. Do not treat ordinary in-flow content scrolled above the fold
    // (for example after a footer jump) as hidden — those controls stay matchable
    // and clickable after scroll-into-view.
    const clip = style.getPropertyValue("clip").trim();
    if (/^rect\(\s*0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?[\s,]+0(?:px)?\s*\)$/i.test(clip)) {
      return true;
    }
    const clipPath = style.getPropertyValue("clip-path").trim();
    if (
      /^inset\(\s*100%\s*\)$/i.test(clipPath) ||
      /^circle\(\s*0(?:px)?(?:\s+at\s+[^)]+)?\)$/i.test(clipPath)
    ) {
      return true;
    }
    if (/(?:^|[^a-z-])scale\(\s*0(?:[,\s]+0)?\s*\)/i.test(style.transform || "")) {
      return true;
    }
    const position = style.position;
    if (position === "absolute" || position === "fixed") {
      const left = Number.parseFloat(style.left);
      const top = Number.parseFloat(style.top);
      if ((Number.isFinite(left) && left <= -999) || (Number.isFinite(top) && top <= -999)) {
        return true;
      }
      if (rect.right <= -5000 || rect.bottom <= -5000) {
        return true;
      }
    }
    void element;
    return false;
  };

  const textNodes = queryAllDeep("label") as HTMLLabelElement[];
  const labelTexts = new WeakMap<Element, string>();
  const labelTextFor = (label: Element): string => {
    const cached = labelTexts.get(label);
    if (cached !== undefined) {
      return cached;
    }
    const ariaLabel = collapse(label.getAttribute("aria-label"));
    if (ariaLabel.length > 0) {
      labelTexts.set(label, ariaLabel);
      return ariaLabel;
    }
    const parts: string[] = [];
    const collect = (node: Node): void => {
      if (node.nodeType === 3) {
        const value = collapse(node.nodeValue);
        if (value.length > 0) {
          parts.push(value);
        }
        return;
      }
      if (node.nodeType !== 1) {
        return;
      }
      const element = node as HTMLElement;
      const tag = element.tagName.toLowerCase();
      if (controlTags[tag] === true) {
        return;
      }
      for (const child of Array.from(node.childNodes)) {
        collect(child);
      }
    };
    collect(label);
    const text = collapse(parts.join(" ")) || collapse(label.textContent);
    labelTexts.set(label, text);
    return text;
  };
  const labelsByFor = new Map<string, string[]>();
  for (const label of textNodes) {
    const htmlFor = collapse(label.getAttribute("for"));
    if (htmlFor.length === 0) {
      continue;
    }
    const text = labelTextFor(label);
    if (text.length === 0) {
      continue;
    }
    const existing = labelsByFor.get(htmlFor) ?? [];
    if (!existing.includes(text)) {
      existing.push(text);
    }
    labelsByFor.set(htmlFor, existing);
  }

  const referencedText = (
    idList: string | null,
    visited: Set<Element> = new Set(),
    depth = 0,
  ): string => {
    if (!idList || depth > 4) {
      return "";
    }
    const parts: string[] = [];
    const seen = new Set<string>();
    for (const rawId of idList.split(/\s+/)) {
      const id = rawId.trim();
      if (id.length === 0 || seen.has(id)) {
        continue;
      }
      seen.add(id);
      const referenced = getByIdDeep(id);
      if (!referenced || visited.has(referenced)) {
        continue;
      }
      visited.add(referenced);
      const ariaLabel = collapse(referenced.getAttribute("aria-label"));
      let value = ariaLabel;
      if (value.length === 0) {
        const nested = referenced.getAttribute("aria-labelledby");
        if (nested) {
          value = referencedText(nested, visited, depth + 1);
        }
      }
      if (value.length === 0) {
        value = collapse(referenced.textContent);
      }
      if (value.length === 0) {
        value = collapse(referenced.getAttribute("title"));
      }
      visited.delete(referenced);
      if (value.length > 0 && !parts.includes(value)) {
        parts.push(value);
      }
    }
    return parts.join(" ");
  };

  const accessibleNameFor = (
    element: HTMLElement,
    tag: string,
    attributes: Record<string, string>,
  ): string => {
    const labelledBy = referencedText(element.getAttribute("aria-labelledby"));
    if (labelledBy.length > 0) {
      return labelledBy;
    }
    const ariaLabel = collapse(element.getAttribute("aria-label"));
    if (ariaLabel.length > 0) {
      return ariaLabel;
    }
    const labelParts: string[] = [];
    const htmlId = collapse(element.getAttribute("id"));
    if (htmlId.length > 0) {
      for (const value of labelsByFor.get(htmlId) ?? []) {
        if (!labelParts.includes(value)) {
          labelParts.push(value);
        }
      }
    }
    let ancestor: Element | null = element.parentElement;
    while (ancestor) {
      if (ancestor.tagName.toLowerCase() === "label") {
        const value = labelTextFor(ancestor);
        if (value.length > 0 && !labelParts.includes(value)) {
          labelParts.push(value);
        }
      }
      ancestor = parentOrHost(ancestor);
    }
    if (labelParts.length > 0) {
      return labelParts.join(" ");
    }
    const type = (attributes.type ?? "").trim().toLowerCase();
    if (
      tag === "input" &&
      (type === "submit" || type === "button" || type === "reset" || type === "image")
    ) {
      const value = collapse(attributes.value);
      if (value.length > 0) {
        return value;
      }
    }
    const isPlaceholderTarget =
      tag === "textarea" ||
      (tag === "input" &&
        !["button", "submit", "reset", "checkbox", "radio", "hidden", "image", "file", "range", "color"].includes(type));
    if (isPlaceholderTarget) {
      const placeholder = collapse(element.getAttribute("placeholder"));
      if (placeholder.length > 0) {
        return placeholder;
      }
    }
    const alt = collapse(element.getAttribute("alt"));
    if (alt.length > 0 && (tag === "img" || tag === "area" || (tag === "input" && type === "image"))) {
      return alt;
    }
    if (tag !== "input" && tag !== "select" && tag !== "textarea") {
      const text = visibleTextFor(element);
      if (text.length > 0) {
        return text;
      }
    }
    const title = collapse(element.getAttribute("title"));
    if (title.length > 0) {
      return title;
    }
    const describedBy = referencedText(element.getAttribute("aria-describedby"));
    if (describedBy.length > 0) {
      return describedBy;
    }
    const ariaDescription = collapse(element.getAttribute("aria-description"));
    if (ariaDescription.length > 0) {
      return ariaDescription;
    }
    return collapse(attributes.name) || collapse(attributes.value) || "";
  };

  const visibleTextFor = (root: HTMLElement): string => {
    const parts: string[] = [];
    const collect = (node: Node): void => {
      if (node.nodeType === 3) {
        const value = collapse(node.nodeValue);
        if (value.length > 0) {
          parts.push(value);
        }
        return;
      }
      if (node.nodeType !== 1) {
        return;
      }
      const child = node as HTMLElement;
      if ((child.getAttribute("aria-hidden") ?? "").trim().toLowerCase() === "true") {
        return;
      }
      const childTag = child.tagName.toLowerCase();
      if (childTag === "script" || childTag === "style" || childTag === "noscript") {
        return;
      }
      for (const nested of Array.from(child.childNodes)) {
        collect(nested);
      }
    };
    for (const child of Array.from(root.childNodes)) {
      collect(child);
    }
    return collapse(parts.join(" "));
  };

  const roleFor = (
    element: HTMLElement,
    tag: string,
    attributes: Record<string, string>,
  ): string => {
    if (tag === "input" && (attributes.type ?? "").trim().toLowerCase() === "hidden") {
      return "";
    }
    const explicit = collapse(attributes.role);
    if (explicit.length > 0) {
      return explicit.toLowerCase().split(/\s+/)[0] ?? "";
    }
    if (tag === "a" && element.hasAttribute("href")) {
      return "link";
    }
    if (tag === "button" || tag === "summary") {
      return "button";
    }
    if (tag === "select") {
      return element.hasAttribute("multiple") ? "listbox" : "combobox";
    }
    if (tag === "textarea") {
      return "textbox";
    }
    if (tag === "option") {
      return "option";
    }
    const contentEditable = attributes.contenteditable;
    if (
      contentEditable !== undefined &&
      ["", "true", "plaintext-only"].includes(contentEditable.trim().toLowerCase())
    ) {
      return "textbox";
    }
    if (tag === "input") {
      const type = (attributes.type ?? "text").trim().toLowerCase();
      if (type === "hidden") {
        return "";
      }
      if (type === "checkbox") {
        return "checkbox";
      }
      if (type === "radio") {
        return "radio";
      }
      if (type === "submit" || type === "button" || type === "reset" || type === "image") {
        return "button";
      }
      if (type === "search") {
        return "searchbox";
      }
      if (type === "range") {
        return "slider";
      }
      if (type === "number") {
        return "spinbutton";
      }
      return "textbox";
    }
    if (attributes.onclick !== undefined) {
      return "button";
    }
    return "";
  };

  const htmlIdIsUnique = (id: string): boolean => {
    if (id.length === 0) {
      return false;
    }
    try {
      return queryAllDeep(`#${escapeIdentifier(id)}`).length === 1;
    } catch {
      return document.querySelectorAll(`#${escapeIdentifier(id)}`).length === 1;
    }
  };

  const uniqueSelector = (element: HTMLElement): string => {
    const testId = collapse(element.getAttribute("data-testid"));
    if (testId.length > 0) {
      return `[data-testid="${escapeAttribute(testId)}"]`;
    }
    const parts: string[] = [];
    let current: Element | null = element;
    while (current && current.nodeType === 1) {
      const tag = current.tagName.toLowerCase();
      const currentId = collapse(current.getAttribute("id"));
      if (currentId.length > 0 && htmlIdIsUnique(currentId)) {
        parts.unshift(`#${escapeIdentifier(currentId)}`);
        break;
      }
      const currentTestId = collapse(current.getAttribute("data-testid"));
      if (currentTestId.length > 0) {
        parts.unshift(`[data-testid="${escapeAttribute(currentTestId)}"]`);
        break;
      }
      let position = 1;
      let sibling = current.previousElementSibling;
      while (sibling) {
        if (sibling.tagName === current.tagName) {
          position += 1;
        }
        sibling = sibling.previousElementSibling;
      }
      parts.unshift(`${tag}:nth-of-type(${position})`);
      if (current.parentElement === document.body) {
        parts.unshift("body");
        break;
      }
      const next = parentOrHost(current);
      if (!next) {
        break;
      }
      current = next;
    }
    return parts.length > 0 ? parts.join(" > ") : "body";
  };

  const landmarkFor = (
    element: Element,
  ): "header" | "nav" | "main" | "aside" | "footer" | undefined => {
    let current: Element | null = element;
    while (current) {
      const tag = current.tagName.toLowerCase();
      const role = collapse(current.getAttribute("role")).toLowerCase();
      if (tag === "main" || role === "main") {
        return "main";
      }
      if (tag === "nav" || role === "navigation") {
        return "nav";
      }
      if (tag === "header" || role === "banner") {
        return "header";
      }
      if (tag === "aside" || role === "complementary") {
        return "aside";
      }
      if (tag === "footer" || role === "contentinfo") {
        return "footer";
      }
      current = parentOrHost(current);
    }
    return undefined;
  };

  const resolvedHrefFor = (element: HTMLElement): string | undefined => {
    const raw = collapse(element.getAttribute("href"));
    if (raw.length === 0) {
      return undefined;
    }
    try {
      return new URL(raw, location.href).href;
    } catch {
      return raw;
    }
  };

  const enclosingRow = (element: Element): Element | null => {
    let current: Element | null = parentOrHost(element);
    while (current) {
      const tag = current.tagName.toLowerCase();
      const role = collapse(current.getAttribute("role")).toLowerCase();
      if (tag === "li" || tag === "tr" || role === "listitem" || role === "row") {
        return current;
      }
      current = parentOrHost(current);
    }
    return null;
  };

  const compactRowLabel = (row: Element, control: HTMLElement, accessibleName: string): string => {
    const labels = Array.from(row.querySelectorAll("label"));
    for (const label of labels) {
      const text = labelTextFor(label);
      if (text.length > 0 && text !== accessibleName) {
        return text.slice(0, 80);
      }
    }
    let text = collapse((row as HTMLElement).innerText || row.textContent);
    if (accessibleName.length > 0) {
      text = collapse(text.split(accessibleName).join(" "));
    }
    const controlText = collapse(control.innerText || control.textContent);
    if (controlText.length > 0 && controlText !== accessibleName) {
      text = collapse(text.split(controlText).join(" "));
    }
    return text.slice(0, 80);
  };

  const rowIndexFor = (row: Element): number => {
    const parent = row.parentElement;
    if (!parent) {
      return 1;
    }
    const siblings = Array.from(parent.children).filter((child) => {
      const tag = child.tagName.toLowerCase();
      const role = collapse(child.getAttribute("role")).toLowerCase();
      return tag === row.tagName.toLowerCase() || role === "listitem" || role === "row";
    });
    const index = siblings.indexOf(row);
    return index >= 0 ? index + 1 : 1;
  };

  const panelIsHidden = (panel: Element): boolean => {
    if (!(panel instanceof HTMLElement)) {
      return false;
    }
    if (panel.hasAttribute("hidden") || panel.getAttribute("aria-hidden") === "true") {
      return true;
    }
    const style = window.getComputedStyle(panel);
    return (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    );
  };

  const disclosureFor = (element: Element): HTMLElement | null => {
    // Ownership only: details/summary, aria-controls, or a disclosure button
    // whose adjacent/sibling panel is hidden and contains the element.
    // Sharing a landmark with an unrelated overflow button is not ownership.
    let current: Element | null = element;
    while (current) {
      const tag = current.tagName.toLowerCase();
      if (tag === "body" || tag === "html") {
        break;
      }
      if (tag === "details") {
        const summary = current.querySelector(":scope > summary");
        if (summary instanceof HTMLElement && summary !== element && !(current as HTMLDetailsElement).open) {
          return summary;
        }
      }
      current = parentOrHost(current);
    }

    // Prefer the innermost aria-controls owner. Outer shells such as a hidden
    // hamburger that wraps every menu panel must not beat the visible tab that
    // actually opens the collapsed item.
    const controlledBy = Array.from(
      document.querySelectorAll("[aria-expanded='false'][aria-controls]"),
    ) as HTMLElement[];
    let ownedBy: HTMLElement | null = null;
    let ownedPanel: Element | null = null;
    for (const button of controlledBy) {
      if (button === element || button.contains(element)) {
        continue;
      }
      const controlledId = collapse(button.getAttribute("aria-controls")).split(/\s+/)[0] ?? "";
      if (!controlledId) {
        continue;
      }
      const controlled = document.getElementById(controlledId);
      if (!controlled || !(controlled === element || controlled.contains(element))) {
        continue;
      }
      if (!ownedPanel || ownedPanel.contains(controlled)) {
        ownedBy = button;
        ownedPanel = controlled;
      }
    }
    if (ownedBy) {
      return ownedBy;
    }

    const toggles = Array.from(document.querySelectorAll("[aria-expanded='false']")) as HTMLElement[];
    for (const button of toggles) {
      if (button === element || button.contains(element)) {
        continue;
      }
      const next = button.nextElementSibling;
      if (next && next.contains(element) && panelIsHidden(next)) {
        return button;
      }
      const parent = button.parentElement;
      if (!parent) {
        continue;
      }
      for (const sibling of Array.from(parent.children)) {
        if (sibling === button || !(sibling instanceof HTMLElement)) {
          continue;
        }
        if (sibling.contains(element) && panelIsHidden(sibling)) {
          return button;
        }
      }
    }
    return null;
  };

  const selector = [
    "a[href]",
    "button",
    "input:not([type='hidden'])",
    "select",
    "textarea",
    "summary",
    "option",
    "[contenteditable]",
    "[role]",
    "[onclick]",
  ].join(",");

  const scope = globalThis as unknown as {
    __vtbCdpHandles?: Map<string, HTMLElement>;
    __vtbCdpSeq?: number;
  };
  const sequence = (scope.__vtbCdpSeq ?? 0) + 1;
  scope.__vtbCdpSeq = sequence;
  const handles = new Map<string, HTMLElement>();
  scope.__vtbCdpHandles = handles;

  const nodes = queryAllDeep(selector);
  const elements: ExtractedElement[] = [];
  const usedElementIds = new Set<string>();
  const uniquifyElementId = (base: string): string => {
    if (!usedElementIds.has(base)) {
      usedElementIds.add(base);
      return base;
    }
    let suffix = 2;
    let candidate = `${base}_${suffix}`;
    while (usedElementIds.has(candidate)) {
      suffix += 1;
      candidate = `${base}_${suffix}`;
    }
    usedElementIds.add(candidate);
    return candidate;
  };
  const activeModal = findActiveModal();

  nodes.forEach((element, index) => {
    const tagName = element.tagName.toLowerCase();
    const attributes: Record<string, string> = {};
    for (const attribute of Array.from(element.attributes)) {
      attributes[attribute.name] = attribute.value;
    }
    const role = roleFor(element, tagName, attributes);
    if (interactiveRoles[role] !== true) {
      return;
    }

    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const hidden =
      hasHiddenAncestor(element) ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      style.getPropertyValue("content-visibility").trim() === "hidden" ||
      isOffscreen(element, rect, style);
    const visible = !hidden;
    const collapsed =
      !visible &&
      tagName !== "option" &&
      disclosureFor(element) !== null &&
      !hasHiddenAncestor(element);
    if (!includeHidden && !visible && !collapsed) {
      return;
    }

    if (activeModal && !composedContains(activeModal, element) && element !== activeModal) {
      attributes["data-vtb-layer"] = "background";
      if (!includeHidden) {
        return;
      }
    } else if (activeModal) {
      attributes["data-vtb-layer"] = "foreground";
    }
    const shadowRoot = element.getRootNode();
    if (shadowRoot instanceof ShadowRoot) {
      attributes["data-shadow-root"] = shadowRoot.host.id || "open";
    }

    const enabled = !isDisabled(element, attributes);
    const accessibleName = accessibleNameFor(element, tagName, attributes);
    const href = resolvedHrefFor(element);
    const landmark = landmarkFor(element);
    const row = enclosingRow(element);
    if (row) {
      const rowLabel = compactRowLabel(row, element, accessibleName);
      if (rowLabel.length > 0) {
        attributes["data-row-label"] = rowLabel;
        attributes["data-row-index"] = String(rowIndexFor(row));
      }
    }
    if (collapsed) {
      attributes["data-vtb-collapsed"] = "true";
      const disclosure = disclosureFor(element);
      if (disclosure) {
        attributes["data-vtb-disclosure"] = uniqueSelector(disclosure);
      }
    }
    const id = element.getAttribute("id");
    if (tagName === "select") {
      const optionLabels: string[] = [];
      for (const option of Array.from((element as HTMLSelectElement).options ?? [])) {
        const label = collapse(option.label || option.text || option.value);
        const value = collapse(option.value);
        if (label && !optionLabels.includes(label)) {
          optionLabels.push(label);
        }
        if (value && !optionLabels.includes(value)) {
          optionLabels.push(value);
        }
      }
      if (optionLabels.length > 0) {
        attributes.options = optionLabels.join(",");
      }
    }
    const rawText =
      tagName === "input" || tagName === "textarea" || tagName === "select"
        ? (element as HTMLInputElement).value || ""
        : element.innerText || element.textContent || "";

    const handleId = `h${sequence}_${elements.length + 1}`;
    handles.set(handleId, element);
    elements.push({
      elementId: uniquifyElementId(id ? `el_${id}` : `el_${index + 1}`),
      handleId,
      role,
      accessibleName,
      text: collapse(rawText),
      tagName,
      attributes,
      boundingBox: {
        x: rect.x,
        y: rect.y,
        width: Math.max(0, rect.width),
        height: Math.max(0, rect.height),
      },
      visible,
      enabled,
      focused:
        document.activeElement === element ||
        (element.getRootNode() instanceof ShadowRoot &&
          (element.getRootNode() as ShadowRoot).activeElement === element),
      selector: id && htmlIdIsUnique(id) ? `#${escapeIdentifier(id)}` : uniqueSelector(element),
      ...(href ? { href } : {}),
      ...(landmark ? { landmark } : {}),
    });
  });

  return {
    url: location.href,
    title: document.title,
    viewport: { width: window.innerWidth || 1280, height: window.innerHeight || 720 },
    pageLanguage: document.documentElement?.lang?.startsWith("zh")
      ? "zh"
      : document.documentElement?.lang?.startsWith("en")
        ? "en"
        : "unknown",
    elements,
  };
};

export function extractInteractiveElementsExpression(includeHidden: boolean): string {
  return `(${EXTRACT_INTERACTIVE_ELEMENTS_CDP.toString()})(${JSON.stringify({ includeHidden })})`;
}
