import { describe, expect, it } from "vitest";
import { applyConfidenceGate, intentRequiresConfirmation } from "../src/index.ts";
import { clickSubmitIntent } from "./helpers.ts";
import { SCHEMA_VERSION } from "@talonlabs/protocol";

describe("tab navigation is not treated as a high-risk financial click", () => {
  it("does not require confirmation when the matched control is a tab", () => {
    const intent = clickSubmitIntent({
      target: {
        raw: "Checkout",
        normalized: "Checkout",
        locale: "en",
        roleHint: "button",
        nameHint: "Checkout",
        crossLingual: false,
      },
      safety: { riskLevel: "high", requiresConfirmation: true, reasons: ["high-risk click"] },
    });
    expect(intentRequiresConfirmation(intent, "tab", "Checkout")).toBe(false);
    expect(intentRequiresConfirmation(intent, "tab")).toBe(true);
    expect(intentRequiresConfirmation(intent, "button")).toBe(true);
  });

  it("executes a high-risk labeled tab after the matcher selects it", () => {
    const intent = clickSubmitIntent({
      intentId: "intent_tab",
      target: {
        raw: "Checkout",
        normalized: "Checkout",
        locale: "en",
        roleHint: "button",
        nameHint: "Checkout",
        crossLingual: false,
      },
      safety: { riskLevel: "high", requiresConfirmation: true, reasons: ["high-risk click"] },
    });
    const gated = applyConfidenceGate(
      intent,
      {
        schemaVersion: SCHEMA_VERSION,
        intentId: "intent_tab",
        snapshotId: "snap_tab",
        calibratedScore: 0.95,
        decision: "confirm",
        failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
        selectedCandidate: {
          schemaVersion: SCHEMA_VERSION,
          elementId: "el_tab",
          fingerprint: "fp_tab",
          score: 0.95,
          rank: 1,
          reasons: ["accessible name exact match"],
          crossLingual: {
            queryLocale: "en",
            elementLocale: "en",
            strategy: "exact",
            queryText: "Checkout",
            matchedText: "Checkout",
          },
        },
        candidates: [],
        thresholds: { executeMin: 0.82, confirmMin: 0.55 },
        policyNotes: [],
      },
      "snap_tab",
      {
        schemaVersion: SCHEMA_VERSION,
        snapshotId: "snap_tab",
        sessionId: "sess_tab",
        url: "https://example.test",
        title: "Tabs",
        capturedAt: "2026-12-26T00:00:00.000Z",
        viewport: { width: 1280, height: 720 },
        elements: [
          {
            elementId: "el_tab",
            fingerprint: "fp_tab",
            role: "tab",
            accessibleName: "Checkout",
            text: "Checkout",
            tagName: "button",
            attributes: { role: "tab" },
            boundingBox: { x: 0, y: 0, width: 80, height: 24 },
            visible: true,
            enabled: true,
            focused: false,
            duplicateName: {
              ambiguous: false,
              duplicateCount: 1,
              sharedAccessibleName: null,
              disambiguationKeys: [],
            },
          },
        ],
      },
    );
    expect(gated.decision).toBe("execute");
  });

  it("keeps confirmation when a destructive synonym matches a differently named tab", () => {
    const intent = clickSubmitIntent({
      intentId: "intent_delete_synonym",
      target: {
        raw: "Delete",
        normalized: "Delete",
        locale: "en",
        roleHint: "button",
        nameHint: "Delete",
        crossLingual: false,
      },
      safety: { riskLevel: "high", requiresConfirmation: true, reasons: ["destructive delete"] },
    });
    expect(intentRequiresConfirmation(intent, "tab", "Erase")).toBe(true);
    const gated = applyConfidenceGate(
      intent,
      {
        schemaVersion: SCHEMA_VERSION,
        intentId: "intent_delete_synonym",
        snapshotId: "snap_erase_tab",
        calibratedScore: 0.95,
        decision: "confirm",
        failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
        selectedCandidate: {
          schemaVersion: SCHEMA_VERSION,
          elementId: "el_erase_tab",
          fingerprint: "fp_erase_tab",
          score: 0.95,
          rank: 1,
          reasons: ["lexicon translation"],
          crossLingual: {
            queryLocale: "en",
            elementLocale: "en",
            strategy: "translation",
            queryText: "Delete",
            matchedText: "Erase",
          },
        },
        candidates: [],
        thresholds: { executeMin: 0.82, confirmMin: 0.55 },
        policyNotes: [],
      },
      "snap_erase_tab",
      {
        schemaVersion: SCHEMA_VERSION,
        snapshotId: "snap_erase_tab",
        sessionId: "sess_erase_tab",
        url: "https://example.test",
        title: "Tabs",
        capturedAt: "2026-12-26T00:00:00.000Z",
        viewport: { width: 1280, height: 720 },
        elements: [
          {
            elementId: "el_erase_tab",
            fingerprint: "fp_erase_tab",
            role: "tab",
            accessibleName: "Erase",
            text: "Erase",
            tagName: "button",
            attributes: { role: "tab" },
            boundingBox: { x: 0, y: 0, width: 80, height: 24 },
            visible: true,
            enabled: true,
            focused: false,
            duplicateName: {
              ambiguous: false,
              duplicateCount: 1,
              sharedAccessibleName: null,
              disambiguationKeys: [],
            },
          },
        ],
      },
    );
    expect(gated.decision).toBe("confirm");
    expect(gated.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
  });
});
