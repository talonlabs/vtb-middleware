import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

describe("labels that begin with action verbs", () => {
  it("prefers the exact Open Danger button over a Danger tab", () => {
    const envelope = matchIntent(
      intent({
        action: "click",
        target: {
          raw: "open danger",
          normalized: "open danger",
          locale: "en",
          roleHint: "button",
          nameHint: "open danger",
          crossLingual: false,
        },
      }),
      snapshot([
        element({ elementId: "el_tab", role: "tab", accessibleName: "Danger", tagName: "button" }),
        element({ elementId: "el_open", accessibleName: "Open Danger" }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_open");
  });

  it("still strips a leftover open verb when the control is named Settings", () => {
    const envelope = matchIntent(
      intent({
        action: "click",
        target: {
          raw: "open Settings",
          normalized: "open Settings",
          locale: "en",
          roleHint: "button",
          nameHint: "open Settings",
          crossLingual: false,
        },
      }),
      snapshot([element({ elementId: "el_settings", accessibleName: "Settings" })]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_settings");
  });
});

describe("dialog dismiss matching", () => {
  it("closes the dialog instead of a similarly named Close Session button", () => {
    const envelope = matchIntent(
      intent({
        action: "click",
        target: {
          raw: "Close Dialog",
          normalized: "Close Dialog",
          locale: "en",
          roleHint: "button",
          nameHint: "Close Dialog",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_close_session",
          accessibleName: "Close Session",
          attributes: { id: "dialog-shared", "data-vtb-layer": "foreground" },
        }),
        element({
          elementId: "el_close_dialog",
          accessibleName: "Close Dialog",
          attributes: { id: "dialog-close", "data-vtb-layer": "foreground" },
        }),
        element({
          elementId: "el_confirm",
          accessibleName: "Confirm Close",
          attributes: { id: "dialog-confirm", "data-vtb-layer": "foreground" },
        }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_close_dialog");
  });
});
