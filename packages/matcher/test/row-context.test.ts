import { describe, expect, it } from "vitest";
import { matchIntent } from "../src/index.ts";
import { element, intent, snapshot } from "./helpers.ts";

const ZH_EDIT = "\u7f16\u8f91";
const ZH_QTY = "\u6570\u91cf";
const ROW_CEDAR = "Cedar";
const ROW_MAPLE = "Maple";
const ROW_BIRCH = "Birch";

function tablePage() {
  const rows = [
    { index: 1, label: ROW_CEDAR },
    { index: 2, label: ROW_MAPLE },
    { index: 3, label: ROW_BIRCH },
  ];
  return snapshot(
    rows.flatMap((row) => [
      element({
        elementId: `el_edit_${row.index}`,
        accessibleName: "Edit",
        attributes: {
          id: `edit-${row.index}`,
          "data-row-index": String(row.index),
          "data-row-label": row.label,
        },
      }),
      element({
        elementId: `el_qty_${row.index}`,
        accessibleName: "Quantity",
        role: "textbox",
        tagName: "input",
        attributes: {
          id: `qty-${row.index}`,
          "data-row-index": String(row.index),
          "data-row-label": row.label,
        },
      }),
    ]),
  );
}

describe("row-scoped table matching", () => {
  it("uses ordinal plus row index to select the requested Edit button", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Edit",
          normalized: "Edit",
          locale: "en",
          roleHint: "button",
          nameHint: "Edit",
          ordinal: 2,
          crossLingual: false,
        },
      }),
      tablePage(),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_edit_2");
  });

  it("matches a Chinese quantity hint onto an English table row", () => {
    const envelope = matchIntent(
      intent({
        action: "type",
        target: {
          raw: ZH_QTY,
          normalized: ZH_QTY,
          locale: "zh",
          roleHint: "textbox",
          nameHint: ZH_QTY,
          ordinal: 3,
          crossLingual: true,
        },
        safety: {
          riskLevel: "medium",
          requiresConfirmation: false,
          reasons: ["mutating action"],
        },
      }),
      tablePage(),
    );
    expect(envelope.decision).toBe("execute");
    expect(envelope.selectedCandidate?.elementId).toBe("el_qty_3");
  });

  it("matches a Chinese edit hint onto the scoped English row", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: ZH_EDIT,
          normalized: ZH_EDIT,
          locale: "zh",
          roleHint: "button",
          nameHint: ZH_EDIT,
          ordinal: 1,
          crossLingual: true,
        },
      }),
      tablePage(),
    );
    expect(envelope.selectedCandidate?.elementId).toBe("el_edit_1");
    expect(envelope.decision).toBe("execute");
  });

  it("fail-closes duplicate row actions when no ordinal or label is present", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: "Edit",
          normalized: "Edit",
          locale: "en",
          roleHint: "button",
          nameHint: "Edit",
          crossLingual: false,
        },
      }),
      tablePage(),
    );
    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
  });
});
