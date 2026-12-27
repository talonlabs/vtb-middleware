import type { DOMSnapshot, IntentIR, MatchCandidate } from "@talonlabs/protocol";

const SEARCH_OR_ID_FIELD =
  /\b(?:search|query|filter|find|lookup|look up|id|identifier|code|sku|order|invoice|ticket|reference|serial|tracking|account number)\b|\u641c\u7d22|\u67e5\u8be2|\u7b5b\u9009|\u8ba2\u5355|\u7f16\u53f7/iu;
const SENSITIVE_FIELD = /password|passcode|secret|token|\bpin\b|\u5bc6\u7801/iu;
const IDENTIFIER = /^[A-Za-z]{1,8}(?:[- ]?[0-9]{2,})(?:[- ][A-Za-z0-9]+)*$/;
const HYPHENATED_IDENTIFIER = /\b[A-Z]{1,8}-[0-9]{2,}(?:-[A-Z0-9]+)*\b/g;

function compact(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/[\s-]+/gu, "");
}

function compactSearch(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

function unique(values: Iterable<string>): string[] {
  return [...new Set(values)];
}

/**
 * Restore the spelling of a dictated search term or identifier only when the
 * resolved field or visible page provides unambiguous evidence. Never changes
 * letters or digits, and leaves free-form and sensitive fields untouched.
 */
export function groundTypedValue(
  intent: IntentIR,
  candidate: MatchCandidate | null,
  snapshot: DOMSnapshot | null,
): IntentIR {
  if (intent.action !== "type" || !candidate || !snapshot) {
    return intent;
  }
  const field = snapshot.elements.find((element) => element.elementId === candidate.elementId);
  if (!field) {
    return intent;
  }
  const fieldLabel = [
    field.accessibleName,
    field.attributes["aria-label"] ?? "",
    field.attributes.name ?? "",
  ].join(" ");
  const fieldType = (field.attributes.type ?? "").toLowerCase();
  if (fieldType === "password" || SENSITIVE_FIELD.test(fieldLabel)) {
    return intent;
  }
  if (field.role !== "searchbox" && fieldType !== "search" && !SEARCH_OR_ID_FIELD.test(fieldLabel)) {
    return intent;
  }

  const key =
    typeof intent.parameters.text === "string" && intent.parameters.text.length > 0
      ? "text"
      : typeof intent.parameters.value === "string" && intent.parameters.value.length > 0
        ? "value"
        : null;
  if (!key) {
    return intent;
  }
  const value = intent.parameters[key] as string;
  const hints = [
    field.attributes.placeholder,
    field.attributes.title,
    field.attributes["aria-description"],
    field.attributes["data-format"],
    field.attributes["data-example"],
  ].filter((item): item is string => typeof item === "string" && item.length > 0);

  const visibleTexts: string[] = [];
  for (const element of snapshot.elements) {
    if (!element.visible || element.elementId === field.elementId) {
      continue;
    }
    if (element.role === "textbox" || element.role === "searchbox") {
      continue;
    }
    for (const text of [element.accessibleName, element.text, element.attributes["data-value"] ?? ""]) {
      if (text.trim()) {
        visibleTexts.push(text.trim());
      }
    }
  }

  let grounded = value;
  if (IDENTIFIER.test(value.trim())) {
    const identifiers = unique(
      [...hints, ...visibleTexts].flatMap((text) => text.match(HYPHENATED_IDENTIFIER) ?? []),
    );
    const exact = identifiers.filter((item) => compact(item) === compact(value));
    if (exact.length === 1) {
      grounded = exact[0]!;
    } else if (exact.length === 0) {
      // A field may advertise its identifier format through an example such as
      // "AB-1234". Infer only from that field, never from unrelated page items.
      const examples = unique(hints.flatMap((text) => text.match(HYPHENATED_IDENTIFIER) ?? []));
      const spoken = /^([A-Za-z]{1,8})[ -]?([0-9]{2,})$/.exec(value.trim());
      if (spoken?.[1] && spoken[2] && examples.length > 0) {
        const formats = unique(
          examples.map((example) => {
            const [prefix = "", digits = ""] = example.split("-");
            return example.split("-").length === 2
              ? prefix.length + ":" + digits.length
              : "unsupported";
          }),
        );
        if (
          formats.length === 1 &&
          formats[0] === spoken[1].length + ":" + spoken[2].length
        ) {
          grounded = spoken[1]!.toUpperCase() + "-" + spoken[2];
        }
      }
    }
  } else if (/^[A-Za-z][A-Za-z ]*$/.test(value.trim())) {
    const matches = unique(
      visibleTexts.filter((text) => compactSearch(text) === compactSearch(value)),
    );
    if (matches.length === 1 && !matches.includes(value)) {
      // Preserve the user's capitalization; only restore compound-word spacing
      // when the page contains one unambiguous spelling.
      const match = matches[0]!;
      if (match.toLowerCase() !== value.trim().toLowerCase()) {
        const characters = [...value.replace(/\s+/gu, "")];
        let index = 0;
        grounded = [...match]
          .map((character) => (/\s/u.test(character) ? " " : characters[index++] ?? character))
          .join("");
      }
    }
  }

  if (grounded === value) {
    return intent;
  }
  const parameters = { ...intent.parameters, [key]: grounded };
  if (intent.parameters.text === value) {
    parameters.text = grounded;
  }
  if (intent.parameters.value === value) {
    parameters.value = grounded;
  }
  return { ...intent, parameters };
}
