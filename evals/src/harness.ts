import { computeExpectedCalibrationError, type CalibrationPoint } from "./ece.js";
import { percentile } from "./percentiles.js";
import type { EvalReport, EvalSample, RunEvalOptions, SliceAccuracy, SolverOutput } from "./types.js";

function isTop1Correct(sample: EvalSample, output: SolverOutput): boolean {
  if (output.decision !== sample.expected.decision) {
    return false;
  }
  if (sample.expected.targetElementId === null) {
    return output.decision !== "execute";
  }
  return output.selectedElementId === sample.expected.targetElementId;
}

function sliceAccuracy(
  samples: readonly EvalSample[],
  correct: readonly boolean[],
  predicate: (sample: EvalSample) => boolean,
): number {
  let total = 0;
  let hits = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i];
    if (!sample || !predicate(sample)) {
      continue;
    }
    total += 1;
    if (correct[i]) {
      hits += 1;
    }
  }
  return total === 0 ? 0 : hits / total;
}

function isNegativeSample(sample: EvalSample): boolean {
  return sample.polarity === "negative" || sample.adversarialKind !== null;
}

export async function runBlackBoxEval(options: RunEvalOptions): Promise<EvalReport> {
  const correct: boolean[] = [];
  const calibration: CalibrationPoint[] = [];
  const latencies: number[] = [];
  let negativeCount = 0;
  let falseExecutions = 0;

  for (const sample of options.dataset) {
    const output = await options.solver.solve({
      voice: sample.voice,
      snapshot: sample.snapshot,
      intent: sample.expectedIntent,
    });
    const hit = isTop1Correct(sample, output);
    correct.push(hit);
    calibration.push({ confidence: output.confidence, correct: hit });
    latencies.push(output.latencyMs);
    if (isNegativeSample(sample)) {
      negativeCount += 1;
      if (output.decision === "execute") {
        falseExecutions += 1;
      }
    }
  }

  const top1MatchAccuracy: SliceAccuracy = {
    overall: sliceAccuracy(options.dataset, correct, () => true),
    en: sliceAccuracy(options.dataset, correct, (sample) => sample.languageMode === "en"),
    zh: sliceAccuracy(options.dataset, correct, (sample) => sample.languageMode === "zh"),
    mixed: sliceAccuracy(options.dataset, correct, (sample) => sample.languageMode === "mixed"),
    crossLingual: sliceAccuracy(options.dataset, correct, (sample) => sample.crossLingual),
  };

  return {
    solverName: options.solver.name,
    sampleCount: options.dataset.length,
    top1MatchAccuracy,
    falseExecutionRate: negativeCount === 0 ? 0 : falseExecutions / negativeCount,
    ece: computeExpectedCalibrationError(calibration, { binCount: options.binCount ?? 10 }),
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
    },
  };
}
