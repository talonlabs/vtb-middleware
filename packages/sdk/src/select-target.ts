import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";

const SELECT_ROLES = new Set(["combobox", "listbox"]);

export interface BareSelectResolution {
  target: string | null;
  clarification: string | null;
}

function isSelectControl(element: InteractiveElement): boolean {
  if (!element.visible || !element.enabled) {
    return false;
  }
  const role = element.role.trim().toLowerCase();
  const tag = element.tagName.trim().toLowerCase();
  return SELECT_ROLES.has(role) || tag === "select";
}

function optionTokens(element: InteractiveElement): string[] {
  const raw = [
    element.attributes.options,
    element.attributes["data-options"],
    element.attributes["aria-options"],
  ]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(",");
  const fromAttributes = raw
    .split(/[|,]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  const fromText = element.text.trim();
  return fromText.length > 0 ? [...fromAttributes, fromText] : fromAttributes;
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function labelMatches(element: InteractiveElement, option: string): boolean {
  const needle = normalizeToken(option);
  if (needle.length === 0) {
    return false;
  }
  const labels = [element.accessibleName, element.attributes.name, element.attributes.id, element.attributes["aria-label"]]
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map(normalizeToken);
  return labels.some((label) => label === needle);
}

function optionMatches(element: InteractiveElement, option: string): boolean {
  const needle = normalizeToken(option);
  return optionTokens(element).some((candidate) => normalizeToken(candidate) === needle);
}

function controlLabel(element: InteractiveElement): string {
  return element.accessibleName.trim() || element.attributes.name?.trim() || element.attributes.id?.trim() || element.elementId;
}

/**
 * Resolve a bare "select <option>" utterance against the current snapshot.
 * A single select/combobox wins immediately. Otherwise a unique label or
 * option match is required. Ambiguous pages return a clarification instead of
 * guessing a default control such as Country.
 */
export function resolveBareSelectTarget(
  snapshot: DOMSnapshot | null,
  option: string,
): BareSelectResolution {
  if (!snapshot) {
    return {
      target: null,
      clarification: "Name the dropdown to select from.",
    };
  }

  const controls = snapshot.elements.filter(isSelectControl);
  if (controls.length === 1 && controls[0]) {
    return { target: controlLabel(controls[0]), clarification: null };
  }

  const uniqueOptionMatches = controls.filter((element) => optionMatches(element, option));
  if (uniqueOptionMatches.length === 1 && uniqueOptionMatches[0]) {
    return { target: controlLabel(uniqueOptionMatches[0]), clarification: null };
  }

  const uniqueLabelMatches = controls.filter((element) => labelMatches(element, option));
  if (uniqueLabelMatches.length === 1 && uniqueLabelMatches[0] && uniqueOptionMatches.length === 0) {
    return { target: controlLabel(uniqueLabelMatches[0]), clarification: null };
  }

  if (controls.length === 0) {
    return {
      target: null,
      clarification: "No dropdown is available. Name the control to select from.",
    };
  }

  const names = controls.map(controlLabel).filter((name) => name.length > 0);
  const listed = names.length > 0 ? names.join(", ") : "the available dropdowns";
  const example = names[0] ?? "the dropdown name";
  return {
    target: null,
    clarification: `Several dropdowns are available (${listed}). Say which one to use, for example select ${option} from ${example}.`,
  };
}

const TYPE_ROLES = new Set(["textbox", "searchbox", "combobox"]);

function isTypeControl(element: InteractiveElement): boolean {
  if (!element.visible || !element.enabled) {
    return false;
  }
  const role = element.role.trim().toLowerCase();
  const tag = element.tagName.trim().toLowerCase();
  return TYPE_ROLES.has(role) || tag === "textarea" || tag === "input" || element.attributes.contenteditable !== undefined;
}

function isShadowField(element: InteractiveElement): boolean {
  return typeof element.attributes["data-shadow-root"] === "string" && element.attributes["data-shadow-root"].length > 0;
}

function typeControlLabel(element: InteractiveElement): string {
  return (
    element.accessibleName.trim() ||
    element.attributes["aria-label"]?.trim() ||
    element.attributes.placeholder?.trim() ||
    element.attributes.name?.trim() ||
    element.elementId
  );
}

export function resolveBareTypeTarget(
  snapshot: DOMSnapshot | null,
  hint: string,
): BareSelectResolution {
  if (!snapshot) {
    return { target: null, clarification: "Name the field to type into." };
  }
  const controls = snapshot.elements.filter(isTypeControl);
  const needle = hint.trim().toLowerCase();
  const searchBoxes = controls.filter(
    (element) => element.role === "searchbox" || (element.attributes.type ?? "").toLowerCase() === "search",
  );
  const searchLike = controls.filter((element) => {
    const label = typeControlLabel(element).toLowerCase();
    return element.role === "searchbox" || label.includes("search") || label.includes("find");
  });
  const queryLike = controls.filter((element) => {
    const label = typeControlLabel(element).toLowerCase();
    return (
      label.includes("query") ||
      label.includes("lookup") ||
      label.includes("filter") ||
      (element.role !== "searchbox" && label.includes("find") && !isShadowField(element))
    );
  });
  if ((needle === "search" || needle.length === 0) && searchBoxes.length === 1 && searchBoxes[0]) {
    return { target: typeControlLabel(searchBoxes[0]), clarification: null };
  }
  if ((needle === "search" || needle.length === 0) && searchLike.length === 1 && searchLike[0]) {
    return { target: typeControlLabel(searchLike[0]), clarification: null };
  }
  if (needle === "query" && queryLike.length === 1 && queryLike[0]) {
    return { target: typeControlLabel(queryLike[0]), clarification: null };
  }
  if (needle === "query") {
    const namedSearch = controls.filter((element) => {
      const label = typeControlLabel(element).toLowerCase();
      return element.role !== "searchbox" && (label.includes("search") || label.includes("query") || label.includes("filter"));
    });
    if (namedSearch.length === 1 && namedSearch[0]) {
      return { target: typeControlLabel(namedSearch[0]), clarification: null };
    }
    const textboxes = controls.filter(
      (element) =>
        element.role === "textbox" &&
        element.attributes.contenteditable === undefined &&
        (element.attributes.type ?? "text").toLowerCase() !== "search" &&
        !isShadowField(element),
    );
    if (textboxes.length === 1 && textboxes[0]) {
      return { target: typeControlLabel(textboxes[0]), clarification: null };
    }
  }
  if (controls.length === 1 && controls[0]) {
    return { target: typeControlLabel(controls[0]), clarification: null };
  }
  const named = controls.filter((element) => typeControlLabel(element).toLowerCase() === needle);
  if (named.length === 1 && named[0]) {
    return { target: typeControlLabel(named[0]), clarification: null };
  }
  if (searchLike.length === 1 && searchLike[0] && needle === "search") {
    return { target: typeControlLabel(searchLike[0]), clarification: null };
  }
  return { target: null, clarification: "Name the field to type into." };
}

export function splitConcatenatedFieldValue(
  snapshot: DOMSnapshot | null,
  remainder: string,
): { target: string; value: string } | null {
  if (!snapshot) {
    return null;
  }
  const compact = remainder.replace(/\s+/g, "");
  if (compact.length === 0) {
    return null;
  }
  const labels = snapshot.elements
    .filter(isTypeControl)
    .map((element) => typeControlLabel(element))
    .filter((label) => label.length > 0)
    .sort((left, right) => right.length - left.length);
  for (const label of labels) {
    const compactLabel = label.replace(/\s+/g, "");
    if (compact.toLowerCase().startsWith(compactLabel.toLowerCase()) && compact.length > compactLabel.length) {
      let consumed = 0;
      let index = 0;
      const loweredRemainder = remainder.toLowerCase();
      const loweredLabel = label.toLowerCase();
      while (index < remainder.length && consumed < label.length) {
        if (/\s/.test(remainder[index] ?? "")) {
          index += 1;
          continue;
        }
        if (/\s/.test(label[consumed] ?? "")) {
          consumed += 1;
          continue;
        }
        if (loweredRemainder[index] !== loweredLabel[consumed]) {
          break;
        }
        consumed += 1;
        index += 1;
      }
      while (consumed < label.length && /\s/.test(label[consumed] ?? "")) {
        consumed += 1;
      }
      const value = consumed === label.length ? remainder.slice(index).trim() : compact.slice(compactLabel.length);
      return {
        target: label,
        value,
      };
    }
    if (remainder.toLowerCase().startsWith(label.toLowerCase()) && remainder.length > label.length) {
      return { target: label, value: remainder.slice(label.length).trim() };
    }
  }
  return null;
}
