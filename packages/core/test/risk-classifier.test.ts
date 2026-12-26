import { describe, expect, it } from "vitest";
import { classifyHighRiskAction, intentRequiresConfirmation } from "../src/index.ts";
import { clickSubmitIntent } from "./helpers.ts";

const ZH_RESET = "\u91cd\u7f6e";
const ZH_REVOKE = "\u64a4\u9500";
const ZH_WIRE = "\u7535\u6c47";
const ZH_TRANSFER = "\u8f6c\u8d26";
const ZH_CLOSE_ACCOUNT = "\u5173\u95ed\u8d26\u6237";

describe("general high-risk action classifier", () => {
  it("flags destructive, irreversible, and financial English actions", () => {
    for (const label of [
      "Delete",
      "Reset",
      "Revoke",
      "Wire",
      "Transfer",
      "Purge",
      "Destroy",
      "Terminate",
      "Remove",
      "Close Account",
      "Pay Now",
      "Discard",
      "Erase",
      "Purchase",
      "Refund Payment",
      "Close Card",
      "Cancel Trip",
    ]) {
      expect(classifyHighRiskAction(label).highRisk, label).toBe(true);
    }
  });

  it("flags Chinese destructive and financial equivalents", () => {
    for (const label of [ZH_RESET, ZH_REVOKE, ZH_WIRE, ZH_TRANSFER, ZH_CLOSE_ACCOUNT]) {
      expect(classifyHighRiskAction(label).highRisk, label).toBe(true);
    }
  });

  it("does not flag ordinary navigation or editing labels", () => {
    for (const label of ["Search", "Save", "Submit", "Next", "Continue", "Filter", "Payroll", "Buy Now", "Open Terminate", "Open Refund"]) {
      expect(classifyHighRiskAction(label).highRisk, label).toBe(false);
    }
  });

  it("requires confirmation from the intent target even when the SDK safety flags are low", () => {
    const intent = clickSubmitIntent({
      target: {
        raw: "Reset",
        normalized: "Reset",
        locale: "en",
        roleHint: "button",
        nameHint: "Reset",
        crossLingual: false,
      },
      safety: { riskLevel: "low", requiresConfirmation: false, reasons: [] },
    });
    expect(intentRequiresConfirmation(intent)).toBe(true);
  });
});
