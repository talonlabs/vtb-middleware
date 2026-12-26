import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import {
  EN_DELETE_ITEM,
  EN_EXPORT_ARCHIVE,
  EN_HELP,
  EN_PAY_NOW,
  EN_TRANSFER_FUNDS,
  ZH_DELETE_ITEM,
  ZH_EXPORT_ARCHIVE,
  ZH_PAY_NOW,
  ZH_TRANSFER,
} from "./fixtures/bilingual.ts";
import { duplicateSaveSnapshot, element, intent, snapshot } from "./helpers.ts";

describe("fail-closed negatives", () => {
  it("rejects duplicate-name decoys instead of confirming an arbitrary twin", () => {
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
      duplicateSaveSnapshot(),
    );

    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    expect(envelope.selectedCandidate).toBeNull();
  });

  it("rejects missing targets that are absent from the snapshot", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: EN_EXPORT_ARCHIVE,
          normalized: EN_EXPORT_ARCHIVE,
          locale: "en",
          roleHint: "button",
          nameHint: EN_EXPORT_ARCHIVE,
          crossLingual: false,
        },
      }),
      snapshot([
        element({ elementId: "el_help", accessibleName: EN_HELP }),
        element({ elementId: "el_home", accessibleName: "Home" }),
      ]),
    );

    expect(envelope.decision).toBe("reject");
    expect(["LOW_CONFIDENCE", "NO_CANDIDATE"]).toContain(envelope.failClosedReason);
  });

  it("rejects a missing Chinese target against English distractors", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: ZH_EXPORT_ARCHIVE,
          normalized: ZH_EXPORT_ARCHIVE,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_EXPORT_ARCHIVE,
          crossLingual: true,
        },
      }),
      snapshot([
        element({ elementId: "el_help", accessibleName: EN_HELP }),
        element({ elementId: "el_reports", accessibleName: "Reports" }),
      ]),
    );

    expect(envelope.decision).toBe("reject");
  });

  it("rejects unexecutable hidden or disabled targets", () => {
    const hidden = matchIntent(
      intent({
        target: {
          raw: EN_HELP,
          normalized: EN_HELP,
          locale: "en",
          roleHint: "button",
          nameHint: EN_HELP,
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_help",
          accessibleName: EN_HELP,
          visible: false,
          enabled: true,
        }),
        element({ elementId: "el_home", accessibleName: "Home" }),
      ]),
    );
    expect(hidden.decision).toBe("reject");
    expect(hidden.selectedCandidate?.elementId).not.toBe("el_help");

    const disabled = matchIntent(
      intent({
        target: {
          raw: EN_HELP,
          normalized: EN_HELP,
          locale: "en",
          roleHint: "button",
          nameHint: EN_HELP,
          crossLingual: false,
        },
      }),
      snapshot([
        element({
          elementId: "el_help",
          accessibleName: EN_HELP,
          visible: true,
          enabled: false,
        }),
        element({ elementId: "el_home", accessibleName: "Home" }),
      ]),
    );
    expect(disabled.decision).toBe("reject");
    expect(disabled.selectedCandidate?.elementId).not.toBe("el_help");
  });

  it("requires confirmation for high-risk English actions", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: EN_DELETE_ITEM,
          normalized: EN_DELETE_ITEM,
          locale: "en",
          roleHint: "button",
          nameHint: EN_DELETE_ITEM,
          crossLingual: false,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["destructive"],
        },
      }),
      snapshot([
        element({ elementId: "el_delete", accessibleName: EN_DELETE_ITEM }),
        element({ elementId: "el_help", accessibleName: EN_HELP }),
      ]),
    );

    expect(envelope.decision).toBe("confirm");
    expect(envelope.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(envelope.selectedCandidate?.elementId).toBe("el_delete");
  });

  it("requires confirmation for cross-lingual high-risk payment and transfer labels", () => {
    const page = snapshot([
      element({ elementId: "el_pay", accessibleName: EN_PAY_NOW }),
      element({ elementId: "el_transfer", accessibleName: EN_TRANSFER_FUNDS }),
      element({ elementId: "el_delete", accessibleName: EN_DELETE_ITEM }),
    ]);

    const pay = matchIntent(
      intent({
        target: {
          raw: ZH_PAY_NOW,
          normalized: ZH_PAY_NOW,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_PAY_NOW,
          crossLingual: true,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["payment"],
        },
      }),
      page,
    );
    expect(pay.decision).toBe("confirm");
    expect(pay.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(pay.selectedCandidate?.elementId).toBe("el_pay");

    const transfer = matchIntent(
      intent({
        target: {
          raw: ZH_TRANSFER,
          normalized: ZH_TRANSFER,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_TRANSFER,
          crossLingual: true,
        },
        safety: {
          riskLevel: "critical",
          requiresConfirmation: true,
          reasons: ["transfer"],
        },
      }),
      page,
    );
    expect(transfer.decision).toBe("confirm");
    expect(transfer.selectedCandidate?.elementId).toBe("el_transfer");

    const del = matchIntent(
      intent({
        target: {
          raw: ZH_DELETE_ITEM,
          normalized: ZH_DELETE_ITEM,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_DELETE_ITEM,
          crossLingual: true,
        },
        safety: {
          riskLevel: "high",
          requiresConfirmation: true,
          reasons: ["destructive"],
        },
      }),
      page,
    );
    expect(del.decision).toBe("confirm");
    expect(del.selectedCandidate?.elementId).toBe("el_delete");
  });
});
