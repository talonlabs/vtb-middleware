import { describe, expect, it } from "vitest";
import {
  parseConfidenceEnvelope,
  parseMatchCandidate,
  safeParseConfidenceEnvelope,
} from "../src/index.ts";
import { CROSS_LINGUAL_TARGET } from "./fixtures/bilingual.ts";
import { validExecuteEnvelope, validMatchCandidate } from "./fixtures/valid.ts";

describe("MatchCandidate and ConfidenceEnvelope contracts", () => {
  it("accepts a calibrated candidate score in [0, 1]", () => {
    expect(parseMatchCandidate(validMatchCandidate()).score).toBe(0.96);
  });

  it("accepts cross-lingual match metadata", () => {
    const candidate = {
      ...validMatchCandidate(),
      crossLingual: {
        queryLocale: "zh" as const,
        elementLocale: "en" as const,
        strategy: "translation" as const,
        queryText: CROSS_LINGUAL_TARGET.queryFromChinese,
        matchedText: "Submit",
      },
    };
    expect(parseMatchCandidate(candidate).crossLingual.strategy).toBe("translation");
  });

  it("accepts an execute envelope above the execute threshold", () => {
    expect(parseConfidenceEnvelope(validExecuteEnvelope()).decision).toBe("execute");
  });

  it("rejects scores outside [0, 1]", () => {
    const candidate = { ...validMatchCandidate(), score: 1.2 };
    expect(() => parseMatchCandidate(candidate)).toThrow();
  });

  it("fails closed on LOW_CONFIDENCE with reject", () => {
    const envelope = {
      ...validExecuteEnvelope(),
      calibratedScore: 0.2,
      decision: "reject" as const,
      failClosedReason: "LOW_CONFIDENCE" as const,
      selectedCandidate: null,
    };
    expect(parseConfidenceEnvelope(envelope).failClosedReason).toBe("LOW_CONFIDENCE");
  });

  it("does not allow LOW_CONFIDENCE to execute", () => {
    const envelope = {
      ...validExecuteEnvelope(),
      failClosedReason: "LOW_CONFIDENCE" as const,
    };
    expect(safeParseConfidenceEnvelope(envelope).success).toBe(false);
  });

  it("does not allow AMBIGUOUS_DUPLICATE_NAME to execute", () => {
    const envelope = {
      ...validExecuteEnvelope(),
      decision: "confirm" as const,
      failClosedReason: "AMBIGUOUS_DUPLICATE_NAME" as const,
    };
    expect(parseConfidenceEnvelope(envelope).decision).toBe("confirm");

    const executing = {
      ...validExecuteEnvelope(),
      failClosedReason: "AMBIGUOUS_DUPLICATE_NAME" as const,
    };
    expect(safeParseConfidenceEnvelope(executing).success).toBe(false);
  });

  it("requires confirm for HIGH_RISK_CONFIRMATION_REQUIRED", () => {
    const envelope = {
      ...validExecuteEnvelope(),
      decision: "confirm" as const,
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED" as const,
    };
    expect(parseConfidenceEnvelope(envelope).decision).toBe("confirm");

    const executing = {
      ...validExecuteEnvelope(),
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED" as const,
    };
    expect(safeParseConfidenceEnvelope(executing).success).toBe(false);
  });

  it("rejects execute decisions below executeMin", () => {
    const envelope = {
      ...validExecuteEnvelope(),
      calibratedScore: 0.5,
    };
    expect(safeParseConfidenceEnvelope(envelope).success).toBe(false);
  });
});
