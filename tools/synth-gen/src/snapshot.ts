import {
  SCHEMA_VERSION,
  type DOMSnapshot,
  type InteractiveElement,
  type Locale,
} from "@talonlabs/protocol";

export interface ElementDraft {
  elementId: string;
  role: string;
  accessibleName: string;
  text: string;
  tagName: string;
  attributes: Record<string, string>;
  visible?: boolean;
  enabled?: boolean;
  locale: Locale;
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export function timestampFor(seed: number, index: number): string {
  const base = Date.UTC(2026, 0, 1, 0, 0, 0);
  const offsetMs = ((seed % 10_000) * 1000 + index) * 1000;
  return new Date(base + offsetMs).toISOString();
}

export function buildSnapshot(options: {
  seed: number;
  index: number;
  sessionId: string;
  url: string;
  title: string;
  pageLanguage: Locale;
  drafts: ElementDraft[];
}): DOMSnapshot {
  const nameCounts = new Map<string, number>();
  for (const draft of options.drafts) {
    if (draft.accessibleName.length > 0) {
      nameCounts.set(draft.accessibleName, (nameCounts.get(draft.accessibleName) ?? 0) + 1);
    }
  }

  const elements: InteractiveElement[] = options.drafts.map((draft, elementIndex) => {
    const duplicateCount = draft.accessibleName.length > 0 ? (nameCounts.get(draft.accessibleName) ?? 1) : 1;
    const ambiguous = duplicateCount > 1;
    return {
      elementId: draft.elementId,
      fingerprint: `fp_${options.seed}_${options.index}_${elementIndex}`,
      role: draft.role,
      accessibleName: draft.accessibleName,
      text: draft.text,
      tagName: draft.tagName,
      attributes: draft.attributes,
      boundingBox: draft.boundingBox ?? {
        x: 16,
        y: 16 + elementIndex * 48,
        width: 160,
        height: 32,
      },
      visible: draft.visible ?? true,
      enabled: draft.enabled ?? true,
      focused: false,
      duplicateName: {
        ambiguous,
        duplicateCount,
        sharedAccessibleName: ambiguous ? draft.accessibleName : null,
        disambiguationKeys: ambiguous ? [`ordinal:${elementIndex + 1}`] : [],
      },
      languageHints: {
        accessibleNameLocale: draft.locale,
        textLocale: draft.locale,
      },
    };
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: `snap_${options.seed}_${options.index}`,
    sessionId: options.sessionId,
    url: options.url,
    title: options.title,
    capturedAt: timestampFor(options.seed, options.index),
    viewport: { width: 1280, height: 720 },
    elements,
    pageLanguage: options.pageLanguage,
  };
}
