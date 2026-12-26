import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

describe("foreground modal matching", () => {
  it("prefers the identically named foreground dialog control", () => {
    const envelope = matchIntent(
      intent({
        action: "click",
        target: {
          raw: "Send Invite",
          normalized: "Send Invite",
          locale: "en",
          roleHint: "button",
          nameHint: "Send Invite",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_background",
          accessibleName: "Send Invite",
          attributes: { id: "background-shared", "data-vtb-layer": "background" },
        }),
        element({
          elementId: "el_dialog",
          accessibleName: "Send Invite",
          attributes: { id: "dialog-shared", "data-vtb-layer": "foreground" },
        }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_dialog");
  });
});
