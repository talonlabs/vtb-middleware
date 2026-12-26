import { describe, expect, it } from "vitest";
import { computeExpectedCalibrationError } from "../src/ece.ts";

describe("Expected Calibration Error", () => {
  it("computes exact ECE for a two-bin example", () => {
    // Bin [0.0, 0.5): one sample, confidence 0.1, accuracy 0.0, gap 0.1, weight 1/3
    // Bin [0.5, 1.0]: two samples, mean confidence 0.9, accuracy 0.5, gap 0.4, weight 2/3
    // ECE = (1/3)*0.1 + (2/3)*0.4 = 0.3
    const result = computeExpectedCalibrationError(
      [
        { confidence: 0.9, correct: true },
        { confidence: 0.9, correct: false },
        { confidence: 0.1, correct: false },
      ],
      { binCount: 2 },
    );

    expect(result.binCount).toBe(2);
    expect(result.ece).toBeCloseTo(0.3, 12);
    expect(result.bins).toHaveLength(2);
    expect(result.bins[0]?.count).toBe(1);
    expect(result.bins[0]?.accuracy).toBeCloseTo(0, 12);
    expect(result.bins[0]?.meanConfidence).toBeCloseTo(0.1, 12);
    expect(result.bins[1]?.count).toBe(2);
    expect(result.bins[1]?.accuracy).toBeCloseTo(0.5, 12);
    expect(result.bins[1]?.meanConfidence).toBeCloseTo(0.9, 12);
  });

  it("returns ECE 0 for perfectly calibrated predictions", () => {
    const result = computeExpectedCalibrationError(
      [
        { confidence: 1, correct: true },
        { confidence: 1, correct: true },
        { confidence: 0, correct: false },
        { confidence: 0, correct: false },
      ],
      { binCount: 2 },
    );
    expect(result.ece).toBeCloseTo(0, 12);
  });

  it("places confidence 1.0 in the last bin", () => {
    const result = computeExpectedCalibrationError(
      [{ confidence: 1, correct: true }],
      { binCount: 10 },
    );
    expect(result.bins[9]?.count).toBe(1);
    expect(result.ece).toBeCloseTo(0, 12);
  });
});
