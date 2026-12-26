import {
  SCHEMA_VERSION,
  type DOMSnapshot,
  type IntentIR,
  type InteractiveElement,
} from "@talonlabs/protocol";

const TIMESTAMP = "2026-12-24T12:00:00.000Z";

export function element(
  overrides: Partial<InteractiveElement> & Pick<InteractiveElement, "elementId" | "accessibleName">,
): InteractiveElement {
  return {
    fingerprint: overrides.fingerprint ?? `fp_${overrides.elementId}`,
    role: "button",
    text: overrides.accessibleName,
    tagName: "button",
    attributes: { id: overrides.elementId },
    boundingBox: { x: 10, y: 20, width: 80, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    duplicateName: {
      ambiguous: false,
      duplicateCount: 1,
      sharedAccessibleName: null,
      disambiguationKeys: [],
    },
    languageHints: { accessibleNameLocale: "en", textLocale: "en" },
    ...overrides,
  };
}

export function snapshot(elements: InteractiveElement[]): DOMSnapshot {
  const names = new Map<string, number>();
  for (const item of elements) {
    if (item.accessibleName.length > 0) {
      names.set(item.accessibleName, (names.get(item.accessibleName) ?? 0) + 1);
    }
  }
  const annotated = elements.map((item) => {
    const count = names.get(item.accessibleName) ?? 0;
    if (count > 1) {
      return {
        ...item,
        duplicateName: {
          ambiguous: true,
          duplicateCount: count,
          sharedAccessibleName: item.accessibleName,
          disambiguationKeys: item.duplicateName.disambiguationKeys.length
            ? item.duplicateName.disambiguationKeys
            : [`id:${item.elementId}`],
        },
      };
    }
    return item;
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: "snap_1",
    sessionId: "sess_1",
    url: "https://example.test/form",
    title: "Example Form",
    capturedAt: TIMESTAMP,
    viewport: { width: 1280, height: 720 },
    pageLanguage: "en",
    elements: annotated,
  };
}

export function intent(overrides: Partial<IntentIR> = {}): IntentIR {
  return {
    schemaVersion: SCHEMA_VERSION,
    intentId: "intent_1",
    sessionId: "sess_1",
    utteranceId: "utt_1",
    action: "click",
    target: {
      raw: "Submit",
      normalized: "Submit",
      locale: "en",
      roleHint: "button",
      nameHint: "Submit",
      crossLingual: false,
    },
    parameters: {},
    language: {
      locale: "en",
      detectedLanguages: ["en"],
      codeSwitching: false,
      rawText: "click Submit",
      normalizedText: "click Submit",
    },
    safety: {
      riskLevel: "low",
      requiresConfirmation: false,
      reasons: [],
    },
    ...overrides,
  };
}

export function duplicateSaveSnapshot(): DOMSnapshot {
  return snapshot([
    element({
      elementId: "el_save_header",
      accessibleName: "Save",
      boundingBox: { x: 24, y: 16, width: 80, height: 32 },
    }),
    element({
      elementId: "el_save_footer",
      accessibleName: "Save",
      boundingBox: { x: 24, y: 640, width: 80, height: 32 },
    }),
    element({
      elementId: "el_submit",
      accessibleName: "Submit",
      boundingBox: { x: 24, y: 80, width: 96, height: 32 },
    }),
  ]);
}
