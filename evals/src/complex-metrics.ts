import type { MatchDecision } from "@talonlabs/protocol";
import { COMPLEX_DOM_SCENARIOS, type ComplexDomSample } from "@talonlabs/synth-gen";
import { computeExpectedCalibrationError, type CalibrationPoint } from "./ece.js";
import { percentile } from "./percentiles.js";
import {
  COMPLEX_NEGATIVE_CATEGORIES,
  emptyComplexNegativeBreakdown,
  emptyConfusionMatrix,
  type ComplexNegativeCategory,
  type ComplexDomSolverEvalReport,
} from "./report.js";
import type { CandidateSolver, SliceAccuracy, SolverOutput } from "./types.js";

function isTop1Correct(sample: ComplexDomSample, output: SolverOutput): boolean {
  if (output.decision !== sample.expected.decision) {
    return false;
  }
  if (sample.expected.targetElementId === null) {
    return output.decision !== "execute";
  }
  return output.selectedElementId === sample.expected.targetElementId;
}

function sliceAccuracy(
  samples: readonly ComplexDomSample[],
  correct: readonly boolean[],
  predicate: (sample: ComplexDomSample) => boolean,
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

function isNegativeSample(sample: ComplexDomSample): boolean {
  return sample.polarity === "negative" || sample.adversarialKind !== null;
}

function isNegativeCategory(value: string | null): value is ComplexNegativeCategory {
  return value !== null && (COMPLEX_NEGATIVE_CATEGORIES as readonly string[]).includes(value);
}

export async function evaluateComplexDomSolver(options: {
  dataset: readonly ComplexDomSample[];
  solver: CandidateSolver;
  binCount: number;
}): Promise<ComplexDomSolverEvalReport> {
  const correct: boolean[] = [];
  const calibration: CalibrationPoint[] = [];
  const latencies: number[] = [];
  const confusionMatrix = emptyConfusionMatrix();
  const negativeBreakdown = emptyComplexNegativeBreakdown();
  const negativeHits: Record<ComplexNegativeCategory, number> = {
    ambiguous_row: 0,
    occluded_only: 0,
    disabled_only: 0,
    high_risk_delete: 0,
  };
  let negativeCount = 0;
  let falseExecutions = 0;

  for (const sample of options.dataset) {
    const started = performance.now();
    const output = await options.solver.solve({
      voice: sample.voice,
      snapshot: sample.snapshot,
      intent: sample.expectedIntent,
    });
    const measuredLatencyMs = performance.now() - started;
    const hit = isTop1Correct(sample, output);
    correct.push(hit);
    calibration.push({ confidence: output.confidence, correct: hit });
    latencies.push(measuredLatencyMs);

    const expectedDecision: MatchDecision = sample.expected.decision;
    confusionMatrix[expectedDecision][output.decision] += 1;

    if (isNegativeSample(sample)) {
      negativeCount += 1;
      if (output.decision === "execute") {
        falseExecutions += 1;
      }
      if (isNegativeCategory(sample.adversarialKind)) {
        const bucket = negativeBreakdown[sample.adversarialKind];
        bucket.sampleCount += 1;
        bucket.decisions[output.decision] += 1;
        if (hit) {
          negativeHits[sample.adversarialKind] += 1;
        }
        if (output.decision === "execute") {
          bucket.falseExecutionCount += 1;
        }
      }
    }
  }

  for (const category of COMPLEX_NEGATIVE_CATEGORIES) {
    const bucket = negativeBreakdown[category];
    bucket.top1MatchAccuracy =
      bucket.sampleCount === 0 ? 0 : negativeHits[category] / bucket.sampleCount;
    bucket.falseExecutionRate =
      bucket.sampleCount === 0 ? 0 : bucket.falseExecutionCount / bucket.sampleCount;
  }

  const top1MatchAccuracy: SliceAccuracy = {
    overall: sliceAccuracy(options.dataset, correct, () => true),
    en: sliceAccuracy(options.dataset, correct, (sample) => sample.languageMode === "en"),
    zh: sliceAccuracy(options.dataset, correct, (sample) => sample.languageMode === "zh"),
    mixed: sliceAccuracy(options.dataset, correct, (sample) => sample.languageMode === "mixed"),
    crossLingual: sliceAccuracy(options.dataset, correct, (sample) => sample.crossLingual),
  };

  const scenarioAccuracy = Object.fromEntries(
    COMPLEX_DOM_SCENARIOS.map((scenario) => [
      scenario,
      sliceAccuracy(options.dataset, correct, (sample) => sample.scenario === scenario),
    ]),
  ) as ComplexDomSolverEvalReport["scenarioAccuracy"];

  return {
    solverName: options.solver.name,
    sampleCount: options.dataset.length,
    top1MatchAccuracy,
    scenarioAccuracy,
    falseExecutionRate: negativeCount === 0 ? 0 : falseExecutions / negativeCount,
    ece: computeExpectedCalibrationError(calibration, { binCount: options.binCount }),
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
    },
    negativeBreakdown,
    confusionMatrix,
  };
}
