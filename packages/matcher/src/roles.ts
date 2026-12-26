import type { ActionVerb } from "@talonlabs/protocol";

const CLICK_ROLES = new Set([
  "button",
  "link",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "checkbox",
  "radio",
  "switch",
  "option",
  "treeitem",
]);

const TYPE_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);
const SELECT_ROLES = new Set(["combobox", "listbox", "option", "radio", "menuitemradio"]);

export function isEditableRole(role: string): boolean {
  return TYPE_ROLES.has(role.trim().toLowerCase());
}

export function roleCompatibility(
  action: ActionVerb,
  role: string,
  roleHint?: string,
): number {
  const normalizedRole = role.trim().toLowerCase();
  if (roleHint && normalizedRole === roleHint.trim().toLowerCase()) {
    return 1;
  }

  if (action === "click" || action === "hover") {
    if (CLICK_ROLES.has(normalizedRole)) {
      return 0.92;
    }
    return 0.25;
  }
  if (action === "type") {
    return TYPE_ROLES.has(normalizedRole) ? 0.92 : 0.18;
  }
  if (action === "select") {
    return SELECT_ROLES.has(normalizedRole) ? 0.92 : 0.2;
  }
  if (action === "scroll") {
    return 0.55;
  }
  return 0.5;
}
