import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

describe("matcher label disambiguation", () => {
  it("executes From Station instead of treating To Station as an equal rival", () => {
    const envelope = matchIntent(
      intent({
        action: "type",
        target: {
          raw: "from station",
          normalized: "from station",
          locale: "en",
          roleHint: "textbox",
          nameHint: "from station",
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_from",
          accessibleName: "From Station",
          role: "textbox",
          tagName: "input",
        }),
        element({
          elementId: "el_to",
          accessibleName: "To Station",
          role: "textbox",
          tagName: "input",
        }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_from");
  });

  it("scrolls to Continue even when a Next synonym sibling is present", () => {
    const envelope = matchIntent(
      intent({
        action: "scroll",
        target: {
          raw: "continue",
          normalized: "continue",
          locale: "en",
          nameHint: "continue",
          crossLingual: false,
        },
      }),
      snapshot([
        element({ elementId: "el_next", accessibleName: "Next" }),
        element({ elementId: "el_continue", accessibleName: "Continue" }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_continue");
  });

  it("clicks a unique Save Draft control when the query is Save", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Save",
          normalized: "Save",
          locale: "zh",
          roleHint: "button",
          nameHint: "Save",
          crossLingual: true,
        },
      }),
      snapshot([
        element({ elementId: "el_draft", accessibleName: "Save Draft" }),
        element({ elementId: "el_submit", accessibleName: "Submit" }),
      ]),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_draft");
  });

  it("confirms duplicate high-risk Delete rows instead of executing or guessing silently", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Delete",
          normalized: "Delete",
          locale: "en",
          roleHint: "button",
          nameHint: "Delete",
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["destructive"],
        },
      }),
      snapshot([
        element({ elementId: "el_delete_1", accessibleName: "Delete" }),
        element({ elementId: "el_delete_2", accessibleName: "Delete" }),
      ]),
    );
    expect(envelope.decision).toBe("confirm");
    expect(envelope.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(envelope.selectedCandidate?.elementId).toBe("el_delete_1");
  });

  it("still fail-closes duplicate low-risk Save buttons", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Save",
          normalized: "Save",
          locale: "en",
          roleHint: "button",
          nameHint: "Save",
          crossLingual: false,
        },
      }),
      snapshot([
        element({ elementId: "el_save_1", accessibleName: "Save" }),
        element({ elementId: "el_save_2", accessibleName: "Save" }),
      ]),
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
