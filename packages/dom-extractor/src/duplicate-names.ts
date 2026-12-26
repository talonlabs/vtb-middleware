import type { DuplicateNameHint, InteractiveElement } from "@talonlabs/protocol";

function uniqueKeys(keys: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const key of keys) {
    const trimmed = key.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function disambiguationKeysFor(
  element: InteractiveElement,
  ordinal: number,
  contextKeys: readonly string[] = [],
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
  for (const contextKey of contextKeys) {
    keys.push(contextKey);
  }
  keys.push(`ordinal:${ordinal}`);
  keys.push(`role:${element.role}`);
  keys.push(
    `bbox:${Math.round(element.boundingBox.x)},${Math.round(element.boundingBox.y)}`,
  );
  if (element.focused) {
    keys.push("focused");
  }
  return uniqueKeys(keys);
}

export function annotateDuplicateNames(
  elements: InteractiveElement[],
  contextByElementId?: Map<string, string[]>,
): InteractiveElement[] {
  const counts = new Map<string, number>();
  for (const element of elements) {
    if (element.accessibleName.length > 0) {
      counts.set(
        element.accessibleName,
        (counts.get(element.accessibleName) ?? 0) + 1,
      );
    }
  }
  const seen = new Map<string, number>();

  return elements.map((element) => {
    if (element.accessibleName.length === 0) {
      const hint: DuplicateNameHint = {
        ambiguous: false,
        duplicateCount: 0,
        sharedAccessibleName: null,
        disambiguationKeys: [],
      };
      return { ...element, duplicateName: hint };
    }

    const count = counts.get(element.accessibleName) ?? 1;
    if (count <= 1) {
      const hint: DuplicateNameHint = {
        ambiguous: false,
        duplicateCount: 1,
        sharedAccessibleName: null,
        disambiguationKeys: [],
      };
      return { ...element, duplicateName: hint };
    }

    const ordinal = (seen.get(element.accessibleName) ?? 0) + 1;
    seen.set(element.accessibleName, ordinal);
    const hint: DuplicateNameHint = {
      ambiguous: true,
      duplicateCount: count,
      sharedAccessibleName: element.accessibleName,
      disambiguationKeys: disambiguationKeysFor(
        element,
        ordinal,
        contextByElementId?.get(element.elementId) ?? [],
      ),
    };
    return { ...element, duplicateName: hint };
  });
}
