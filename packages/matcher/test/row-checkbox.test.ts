import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

const ZH_CHECK = "\u52fe\u9009";

function todoSnapshot() {
  return snapshot([
    element({
      elementId: "el_toggle_milk",
      accessibleName: "Toggle Todo",
      role: "checkbox",
      tagName: "input",
      attributes: {
        "aria-label": "Toggle Todo",
        "data-row-label": "Buy milk",
        "data-row-index": "1",
      },
      boundingBox: { x: 24, y: 120, width: 24, height: 24 },
    }),
    element({
      elementId: "el_toggle_dog",
      accessibleName: "Toggle Todo",
      role: "checkbox",
      tagName: "input",
      attributes: {
        "aria-label": "Toggle Todo",
        "data-row-label": "Walk dog",
        "data-row-index": "2",
      },
      boundingBox: { x: 24, y: 168, width: 24, height: 24 },
    }),
  ]);
}

describe("enclosing row checkbox disambiguation", () => {
  it("matches a generic row checkbox when the utterance names the item", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Buy milk",
          normalized: "Buy milk",
          locale: "en",
          roleHint: "checkbox",
          nameHint: "Buy milk",
          crossLingual: false,
        },
        parameters: { desiredChecked: true },
      }),
      todoSnapshot(),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_toggle_milk");
  });

  it("prefers the row checkbox over an exact-name label when roleHint is button", () => {
    const page = snapshot([
      ...todoSnapshot().elements,
      element({
        elementId: "el_label_milk",
        accessibleName: "Buy milk",
        text: "Buy milk",
        role: "label",
        tagName: "label",
      }),
      element({
        elementId: "el_delete_milk",
        accessibleName: "Delete",
        role: "button",
        attributes: { "data-row-label": "Buy milk" },
      }),
    ]);
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Buy milk",
          normalized: "Buy milk",
          locale: "en",
          roleHint: "button",
          nameHint: "Buy milk",
          crossLingual: false,
        },
      }),
      page,
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_toggle_milk");
  });

  it("matches a Chinese check command onto the named row checkbox", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Buy milk",
          normalized: "Buy milk",
          locale: "mixed",
          roleHint: "checkbox",
          nameHint: "Buy milk",
          crossLingual: true,
        },
        language: {
          locale: "mixed",
          detectedLanguages: ["zh", "en"],
          codeSwitching: true,
          rawText: `${ZH_CHECK} Buy milk`,
          normalizedText: `${ZH_CHECK} Buy milk`,
        },
        parameters: { desiredChecked: true },
      }),
      todoSnapshot(),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_toggle_milk");
  });

  it("keeps generic duplicate row checkboxes fail-closed when the item is unnamed", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Toggle Todo",
          normalized: "Toggle Todo",
          locale: "en",
          roleHint: "checkbox",
          nameHint: "Toggle Todo",
          crossLingual: false,
        },
      }),
      todoSnapshot(),
    );

    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
