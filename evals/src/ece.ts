export interface CalibrationPoint {
  confidence: number;
  correct: boolean;
}

export interface CalibrationBin {
  index: number;
  lower: number;
  upper: number;
  count: number;
  accuracy: number;
  meanConfidence: number;
  gap: number;
}

export interface EceResult {
  ece: number;
  binCount: number;
  sampleCount: number;
  bins: CalibrationBin[];
}

export interface EceOptions {
  binCount?: number;
}

function clampConfidence(value: number): number {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Equal-width Expected Calibration Error.
 * Bin i covers [i/B, (i+1)/B) except the last bin, which is closed on the right so 1.0 is included.
 */
export function computeExpectedCalibrationError(
  points: readonly CalibrationPoint[],
  options: EceOptions = {},
): EceResult {
  const binCount = options.binCount ?? 10;
  if (!Number.isInteger(binCount) || binCount < 1) {
    throw new Error("binCount must be a positive integer");
  }

  const buckets: CalibrationPoint[][] = Array.from({ length: binCount }, () => []);
  for (const point of points) {
    const confidence = clampConfidence(point.confidence);
    const rawIndex = Math.floor(confidence * binCount);
    const index = Math.min(binCount - 1, rawIndex);
    buckets[index]?.push({ confidence, correct: point.correct });
  }

  const bins: CalibrationBin[] = buckets.map((bucket, index) => {
    const lower = index / binCount;
    const upper = (index + 1) / binCount;
    if (bucket.length === 0) {
      return {
        index,
        lower,
        upper,
        count: 0,
        accuracy: 0,
        meanConfidence: 0,
        gap: 0,
      };
    }
    const accuracy = bucket.filter((point) => point.correct).length / bucket.length;
    const meanConfidence = bucket.reduce((sum, point) => sum + point.confidence, 0) / bucket.length;
    return {
      index,
      lower,
      upper,
      count: bucket.length,
      accuracy,
      meanConfidence,
      gap: Math.abs(accuracy - meanConfidence),
    };
  });

  const sampleCount = points.length;
  const ece =
    sampleCount === 0
      ? 0
      : bins.reduce((sum, bin) => sum + (bin.count / sampleCount) * bin.gap, 0);

  return { ece, binCount, sampleCount, bins };
}
