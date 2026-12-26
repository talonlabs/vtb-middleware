import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "@talonlabs/protocol";
import { applyConfidenceGate } from "../src/index.ts";
import { clickSubmitIntent } from "./helpers.ts";

describe("foreground dialog actions are the confirmation surface", () => {
  it("executes a high-risk labeled control inside an open dialog", () => {
    const intent = clickSubmitIntent({
      intentId: "intent_dialog",
      target: {
        raw: "Revoke Access",
        normalized: "Revoke Access",
        locale: "en",
        roleHint: "button",
        nameHint: "Revoke Access",
        crossLingual: false,
      },
      safety: { riskLevel: "high", requiresConfirmation: true, reasons: ["high-risk click"] },
    });
    const gated = applyConfidenceGate(
      intent,
      {
        schemaVersion: SCHEMA_VERSION,
        intentId: "intent_dialog",
        snapshotId: "snap_dialog",
        calibratedScore: 0.96,
        decision: "confirm",
        failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
        selectedCandidate: {
          schemaVersion: SCHEMA_VERSION,
          elementId: "el_dialog",
          fingerprint: "fp_dialog",
          score: 0.96,
          rank: 1,
          reasons: ["accessible name exact match"],
          crossLingual: {
            queryLocale: "en",
            elementLocale: "en",
            strategy: "exact",
            queryText: "Revoke Access",
            matchedText: "Revoke Access",
          },
        },
        candidates: [],
        thresholds: { executeMin: 0.82, confirmMin: 0.55 },
        policyNotes: [],
      },
      "snap_dialog",
      {
        schemaVersion: SCHEMA_VERSION,
        snapshotId: "snap_dialog",
        sessionId: "sess_dialog",
        url: "https://example.test",
        title: "Dialog",
        capturedAt: "2026-12-26T00:00:00.000Z",
        viewport: { width: 1280, height: 720 },
        elements: [
          {
            elementId: "el_dialog",
            fingerprint: "fp_dialog",
            role: "button",
            accessibleName: "Revoke Access",
            text: "Revoke Access",
            tagName: "button",
            attributes: { id: "dialog-shared", "data-vtb-layer": "foreground" },
            boundingBox: { x: 40, y: 40, width: 140, height: 32 },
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
    expect(gated.failClosedReason).toBeNull();
  });

  it("still requires confirmation for a page-level high-risk button", () => {
    const intent = clickSubmitIntent({
      intentId: "intent_page",
      target: {
        raw: "Revoke Token",
        normalized: "Revoke Token",
        locale: "en",
        roleHint: "button",
        nameHint: "Revoke Token",
        crossLingual: false,
      },
      safety: { riskLevel: "high", requiresConfirmation: true, reasons: ["high-risk click"] },
    });
    const gated = applyConfidenceGate(
      intent,
      {
        schemaVersion: SCHEMA_VERSION,
        intentId: "intent_page",
        snapshotId: "snap_page",
        calibratedScore: 0.96,
        decision: "execute",
        failClosedReason: null,
        selectedCandidate: {
          schemaVersion: SCHEMA_VERSION,
          elementId: "el_page",
          fingerprint: "fp_page",
          score: 0.96,
          rank: 1,
          reasons: ["accessible name exact match"],
          crossLingual: {
            queryLocale: "en",
            elementLocale: "en",
            strategy: "exact",
            queryText: "Revoke Token",
            matchedText: "Revoke Token",
          },
        },
        candidates: [],
        thresholds: { executeMin: 0.82, confirmMin: 0.55 },
        policyNotes: [],
      },
      "snap_page",
      {
        schemaVersion: SCHEMA_VERSION,
        snapshotId: "snap_page",
        sessionId: "sess_page",
        url: "https://example.test",
        title: "Page",
        capturedAt: "2026-12-26T00:00:00.000Z",
        viewport: { width: 1280, height: 720 },
        elements: [
          {
            elementId: "el_page",
            fingerprint: "fp_page",
            role: "button",
            accessibleName: "Revoke Token",
            text: "Revoke Token",
            tagName: "button",
            attributes: { id: "high-risk" },
            boundingBox: { x: 40, y: 400, width: 140, height: 32 },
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
