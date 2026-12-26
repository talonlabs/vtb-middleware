const INTERACTIVE_ROLES: Record<string, true> = {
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

const INTERACTIVE_TAGS: Record<string, true> = {
  a: true,
  button: true,
  input: true,
  select: true,
  textarea: true,
  summary: true,
  option: true,
};

const NON_INTERACTIVE_INPUT_TYPES: Record<string, true> = { hidden: true };

export function normalizeRole(role: string | undefined): string {
  const normalized = (role ?? "").trim().toLowerCase();
  if (normalized.length === 0) {
    return "";
  }
  return normalized.split(/\s+/)[0] ?? "";
}

export function implicitRoleFromDom(
  tagName: string,
  attributes: Record<string, string>,
): string | undefined {
  const tag = tagName.toLowerCase();

  if (tag === "input" && (attributes.type ?? "").trim().toLowerCase() === "hidden") {
    return undefined;
  }

  const explicit = normalizeRole(attributes.role);
  if (explicit.length > 0) {
    return explicit;
  }

  if (tag === "a" && attributes.href !== undefined) {
    return "link";
  }
  if (tag === "button" || tag === "summary") {
    return "button";
  }
  if (tag === "select") {
    return attributes.multiple !== undefined ? "listbox" : "combobox";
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
    if (NON_INTERACTIVE_INPUT_TYPES[type] === true) {
      return undefined;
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
  return undefined;
}

export function isInteractiveRole(role: string): boolean {
  return INTERACTIVE_ROLES[normalizeRole(role)] === true;
}

export function isInteractiveTag(tagName: string): boolean {
  return INTERACTIVE_TAGS[tagName.toLowerCase()] === true;
}
