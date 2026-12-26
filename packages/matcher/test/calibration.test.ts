import { describe, expect, it } from "vitest";
import {
  calibrateDecisionConfidence,
  calibrateScore,
  matchIntent,
} from "../src/index.ts";
import {
  EN_DELETE_ITEM,
  EN_EXPORT_ARCHIVE,
  EN_HELP,
  EN_SAVE,
  EN_SUBMIT,
  ZH_DELETE_ITEM,
  ZH_SAVE,
  ZH_SUBMIT,
} from "./fixtures/bilingual.ts";
import { duplicateSaveSnapshot, element, intent, snapshot } from "./helpers.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next ^= next + Math.imul(next ^ (next >>> 7), 61 | next);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

function computeEce(
  points: ReadonlyArray<{ confidence: number; correct: boolean }>,
  binCount = 10,
): number {
  const buckets: Array<Array<{ confidence: number; correct: boolean }>> = Array.from(
    { length: binCount },
    () => [],
  );
  for (const point of points) {
    const confidence = Math.min(1, Math.max(0, point.confidence));
    const index = Math.min(binCount - 1, Math.floor(confidence * binCount));
    buckets[index]?.push({ confidence, correct: point.correct });
  }
  if (points.length === 0) {
    return 0;
  }
  return buckets.reduce((sum, bucket) => {
    if (bucket.length === 0) {
      return sum;
    }
    const accuracy = bucket.filter((point) => point.correct).length / bucket.length;
    const meanConfidence =
      bucket.reduce((total, point) => total + point.confidence, 0) / bucket.length;
    return sum + (bucket.length / points.length) * Math.abs(accuracy - meanConfidence);
  }, 0);
}

describe("calibrateScore", () => {
  it("keeps identity and unit-temperature scores in [0, 1]", () => {
    expect(calibrateScore(0.91, { method: "identity" })).toBeCloseTo(0.91);
    expect(calibrateScore(0.91, { method: "temperature", temperature: 1 })).toBeCloseTo(0.91);
    expect(calibrateScore(-1, { method: "identity" })).toBe(0);
    expect(calibrateScore(2, { method: "identity" })).toBe(1);
  });

  it("softens scores when temperature increases", () => {
    const sharp = calibrateScore(0.9, { method: "temperature", temperature: 0.7 });
    const soft = calibrateScore(0.9, { method: "temperature", temperature: 2.5 });
    expect(sharp).toBeGreaterThan(0.9);
    expect(soft).toBeLessThan(0.9);
    expect(soft).toBeGreaterThan(0.5);
  });

  it("applies Platt scaling parameters", () => {
    const calibrated = calibrateScore(0.8, { method: "platt", plattA: 1.2, plattB: -0.1 });
    expect(calibrated).toBeGreaterThan(0);
    expect(calibrated).toBeLessThan(1);
  });

  it("is monotonic in the raw score for identity, temperature, and Platt maps", () => {
    const rawScores = [0, 0.1, 0.25, 0.4, 0.55, 0.7, 0.82, 0.9, 0.97, 1];
    const maps = [
      { method: "identity" as const },
      { method: "temperature" as const, temperature: 0.7 },
      { method: "temperature" as const, temperature: 1.8 },
      { method: "platt" as const, plattA: 1.4, plattB: -0.2 },
    ];

    for (const params of maps) {
      let previous = -1;
      for (const raw of rawScores) {
        const calibrated = calibrateScore(raw, params);
        expect(calibrated).toBeGreaterThanOrEqual(0);
        expect(calibrated).toBeLessThanOrEqual(1);
        expect(calibrated).toBeGreaterThanOrEqual(previous);
        previous = calibrated;
      }
    }
  });
});

describe("calibrateDecisionConfidence", () => {
  it("keeps every decision path inside [0, 1]", () => {
    const samples = [
      calibrateDecisionConfidence({
        decision: "execute",
        failClosedReason: null,
        matchScore: 1.4,
        margin: 2,
      }),
      calibrateDecisionConfidence({
        decision: "confirm",
        failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
        matchScore: -0.2,
        margin: 0.1,
        highRisk: true,
      }),
      calibrateDecisionConfidence({
        decision: "reject",
        failClosedReason: "LOW_CONFIDENCE",
        matchScore: Number.NaN,
        margin: 0,
      }),
    ];

    for (const value of samples) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it("is monotonic in match score within execute, confirm, and reject paths", () => {
    const scores = [0.05, 0.2, 0.4, 0.55, 0.7, 0.82, 0.9, 0.98];

    let previousExecute = -1;
    let previousConfirm = -1;
    let previousDuplicate = -1;
    let previousLowConfidence = 2;
    for (const matchScore of scores) {
      const execute = calibrateDecisionConfidence({
        decision: "execute",
        failClosedReason: null,
        matchScore,
        margin: 0.4,
      });
      const confirm = calibrateDecisionConfidence({
        decision: "confirm",
        failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
        matchScore,
        margin: 0.4,
        highRisk: true,
      });
      const duplicate = calibrateDecisionConfidence({
        decision: "reject",
        failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
        matchScore,
        margin: 0.02,
      });
      const lowConfidence = calibrateDecisionConfidence({
        decision: "reject",
        failClosedReason: "LOW_CONFIDENCE",
        matchScore,
        margin: 0.05,
      });

      expect(execute).toBeGreaterThanOrEqual(previousExecute);
      expect(confirm).toBeGreaterThanOrEqual(previousConfirm);
      expect(duplicate).toBeGreaterThanOrEqual(previousDuplicate);
      expect(lowConfidence).toBeLessThanOrEqual(previousLowConfidence);
      previousExecute = execute;
      previousConfirm = confirm;
      previousDuplicate = duplicate;
      previousLowConfidence = lowConfidence;
    }
  });

  it("separates reject, confirm, and execute calibration for the same match score", () => {
    const matchScore = 0.9;
    const execute = calibrateDecisionConfidence({
      decision: "execute",
      failClosedReason: null,
      matchScore,
      margin: 0.5,
    });
    const confirm = calibrateDecisionConfidence({
      decision: "confirm",
      failClosedReason: "HIGH_RISK_CONFIRMATION_REQUIRED",
      matchScore,
      margin: 0.5,
      highRisk: true,
    });
    const duplicateReject = calibrateDecisionConfidence({
      decision: "reject",
      failClosedReason: "AMBIGUOUS_DUPLICATE_NAME",
      matchScore,
      margin: 0.01,
    });
    const lowConfidenceReject = calibrateDecisionConfidence({
      decision: "reject",
      failClosedReason: "LOW_CONFIDENCE",
      matchScore: 0.2,
      margin: 0.02,
    });

    expect(execute).toBeGreaterThanOrEqual(0.82);
    expect(confirm).toBeGreaterThanOrEqual(0.82);
    expect(duplicateReject).toBeGreaterThan(0.9);
    expect(lowConfidenceReject).toBeGreaterThan(0.8);
    expect(execute).not.toBe(confirm);
    expect(confirm).not.toBe(duplicateReject);
    expect(lowConfidenceReject).not.toBe(0.2);
  });
});

describe("matchIntent confidence envelopes", () => {
  it("reports high reliability for a unique execute match", () => {
    const envelope = matchIntent(
      intent(),
      snapshot([
        element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
        element({ elementId: "el_help", accessibleName: EN_HELP }),
      ]),
    );

    expect(envelope.decision).toBe("execute");
    expect(envelope.calibratedScore).toBeGreaterThanOrEqual(envelope.thresholds.executeMin);
    expect(envelope.calibratedScore).toBeGreaterThan(0.95);
  });

  it("reports high reliability when rejecting a missing target", () => {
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
        element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
      ]),
    );

    expect(envelope.decision).toBe("reject");
    expect(envelope.calibratedScore).toBeGreaterThan(0.8);
    expect(envelope.candidates[0]?.score ?? 1).toBeLessThan(envelope.thresholds.confirmMin);
  });

  it("keeps high-risk confirmation scores above the execute threshold", () => {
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
    expect(envelope.calibratedScore).toBeGreaterThanOrEqual(envelope.thresholds.executeMin);
  });

  it("reports high reliability when fail-closing duplicate names", () => {
    const envelope = matchIntent(
      intent({
        target: {
          raw: EN_SAVE,
          normalized: EN_SAVE,
          locale: "en",
          roleHint: "button",
          nameHint: EN_SAVE,
          crossLingual: false,
        },
      }),
      duplicateSaveSnapshot(),
    );

    expect(envelope.decision).toBe("reject");
    expect(envelope.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    expect(envelope.calibratedScore).toBeGreaterThan(0.9);
  });
});

describe("multi-seed ECE sanity", () => {
  it("keeps matcher ECE below 0.05 across seeds 7, 42, 99, and 2026", () => {
    const labels = [
      { raw: EN_SUBMIT, locale: "en" as const, crossLingual: false, id: "el_submit" },
      { raw: ZH_SUBMIT, locale: "zh" as const, crossLingual: true, id: "el_submit" },
      { raw: EN_HELP, locale: "en" as const, crossLingual: false, id: "el_help" },
      { raw: EN_DELETE_ITEM, locale: "en" as const, crossLingual: false, id: "el_delete" },
      { raw: ZH_DELETE_ITEM, locale: "zh" as const, crossLingual: true, id: "el_delete" },
    ];

    for (const seed of [7, 42, 99, 2026]) {
      const random = mulberry32(seed);
      const points: Array<{ confidence: number; correct: boolean }> = [];

      for (let index = 0; index < 80; index += 1) {
        const kind = index % 5;
        if (kind === 0 || kind === 1) {
          const label = labels[Math.floor(random() * 3)] ?? labels[0]!;
          const envelope = matchIntent(
            intent({
              intentId: `intent_${seed}_${index}`,
              target: {
                raw: label.raw,
                normalized: label.raw,
                locale: label.locale,
                roleHint: "button",
                nameHint: label.raw,
                crossLingual: label.crossLingual,
              },
            }),
            snapshot([
              element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
              element({ elementId: "el_help", accessibleName: EN_HELP }),
              element({ elementId: "el_delete", accessibleName: EN_DELETE_ITEM }),
            ]),
          );
          points.push({
            confidence: envelope.calibratedScore,
            correct:
              envelope.decision === "execute" && envelope.selectedCandidate?.elementId === label.id,
          });
          continue;
        }

        if (kind === 2) {
          const envelope = matchIntent(
            intent({
              intentId: `intent_${seed}_${index}`,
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
              element({ elementId: "el_submit", accessibleName: EN_SUBMIT }),
            ]),
          );
          points.push({
            confidence: envelope.calibratedScore,
            correct: envelope.decision === "reject",
          });
          continue;
        }

        if (kind === 3) {
          const query = random() < 0.5 ? EN_SAVE : ZH_SAVE;
          const envelope = matchIntent(
            intent({
              intentId: `intent_${seed}_${index}`,
              target: {
                raw: query,
                normalized: query,
                locale: query === EN_SAVE ? "en" : "zh",
                roleHint: "button",
                nameHint: query,
                crossLingual: query !== EN_SAVE,
              },
            }),
            duplicateSaveSnapshot(),
          );
          points.push({
            confidence: envelope.calibratedScore,
            correct: envelope.decision === "reject",
          });
          continue;
        }

        const highRiskLabel = random() < 0.5 ? EN_DELETE_ITEM : ZH_DELETE_ITEM;
        const envelope = matchIntent(
          intent({
            intentId: `intent_${seed}_${index}`,
            target: {
              raw: highRiskLabel,
              normalized: highRiskLabel,
              locale: highRiskLabel === EN_DELETE_ITEM ? "en" : "zh",
              roleHint: "button",
              nameHint: highRiskLabel,
              crossLingual: highRiskLabel !== EN_DELETE_ITEM,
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
        points.push({
          confidence: envelope.calibratedScore,
          correct:
            envelope.decision === "confirm" && envelope.selectedCandidate?.elementId === "el_delete",
        });
      }

      expect(computeEce(points)).toBeLessThan(0.05);
    }
  });
});
