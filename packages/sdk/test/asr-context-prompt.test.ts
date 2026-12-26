import { describe, expect, it } from "vitest";
import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";
import { SCHEMA_VERSION } from "@talonlabs/protocol";
import { buildDomAsrContextPrompt } from "../src/asr-context-prompt.ts";

function element(
  overrides: Partial<InteractiveElement> & Pick<InteractiveElement, "elementId" | "accessibleName">,
): InteractiveElement {
  return {
    fingerprint: `fp_${overrides.elementId}`,
    role: "button",
    text: overrides.accessibleName,
    tagName: "button",
    attributes: {},
    boundingBox: { x: 0, y: 0, width: 40, height: 20 },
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

describe("buildDomAsrContextPrompt", () => {
  it("includes bilingual action verbs and visible interactive labels", () => {
    const snapshot: DOMSnapshot = {
      schemaVersion: SCHEMA_VERSION,
      snapshotId: "snap_ctx",
      sessionId: "sess_ctx",
      url: "https://example.test/spa",
      title: "SPA",
      capturedAt: "2026-12-26T00:00:00.000Z",
      viewport: { width: 1280, height: 720 },
      pageLanguage: "en",
      elements: [
        element({ elementId: "el_refresh", accessibleName: "Refresh Board" }),
        element({ elementId: "el_invite", accessibleName: "Open Invite" }),
        element({
          elementId: "el_query",
          accessibleName: "Query",
          role: "textbox",
          tagName: "input",
        }),
        element({ elementId: "el_hidden", accessibleName: "Hidden", visible: false }),
      ],
    };

    const prompt = buildDomAsrContextPrompt(snapshot);
    expect(prompt).toContain("click");
    expect(prompt).toContain("\u70b9\u51fb");
    expect(prompt).toContain("Refresh Board");
    expect(prompt).toContain("Open Invite");
    expect(prompt).toContain("Query");
    expect(prompt).not.toContain("Hidden");
    expect(prompt.length).toBeLessThanOrEqual(480);
  });
});
