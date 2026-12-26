import { MockBrowserAdapter, type AdapterAction } from "@talonlabs/adapter-spi";
import {
  VoiceBrowserRuntime,
  type ElementMatcher,
  type TurnOutcome,
} from "@talonlabs/core";
import { matchIntent } from "@talonlabs/matcher";
import type { Locale } from "@talonlabs/protocol";
import { percentile } from "./percentiles.js";
import { E2eRuntimeFeedbackSink } from "./e2e-runtime-feedback.js";
import {
  E2E_RUNTIME_CATEGORIES,
  selectE2eRuntimeJourneys,
  type E2eRuntimeCategory,
  type E2eRuntimeJourney,
  type JourneyTurnExpect,
} from "./e2e-runtime-journeys.js";
import { createE2eRuntimeNormalizer } from "./e2e-runtime-normalizer.js";
import { E2E_RUNTIME_PAGE } from "./e2e-runtime-page.js";
import type {
  E2eRuntimeCategoryReport,
  E2eRuntimeEvalOptions,
  E2eRuntimeEvalReport,
  E2eRuntimeJourneyReport,
  E2eRuntimeTurnReport,
} from "./e2e-runtime-report.js";
import { transcribeUtterance } from "./e2e-runtime-voice.js";

const FINGERPRINT_TO_ELEMENT = new Map(
  E2E_RUNTIME_PAGE.elements.map((element) => [element.fingerprint, element.elementId]),
);

function createMatcher(): ElementMatcher {
  return {
    async match(intent, snapshot) {
      return matchIntent(intent, snapshot);
    },
  };
}

function executedElementId(action: AdapterAction | undefined): string | null {
  if (!action || !("fingerprint" in action) || typeof action.fingerprint !== "string") {
    return null;
  }
  return FINGERPRINT_TO_ELEMENT.get(action.fingerprint) ?? action.fingerprint;
}

function evaluateTurn(
  outcome: TurnOutcome,
  executed: string | null,
  spoken: string[],
  latencyMs: number,
  expected: JourneyTurnExpect,
  utterance: string,
): E2eRuntimeTurnReport {
  const failures: string[] = [];
  if (outcome.state !== expected.state) {
    failures.push(`expected state ${expected.state}, got ${outcome.state}`);
  }
  if (executed !== expected.executedElementId) {
    failures.push(
      `expected executed element ${expected.executedElementId ?? "none"}, got ${executed ?? "none"}`,
    );
  }
  if (
    expected.confirmationRequired !== undefined &&
    outcome.confirmationRequired !== expected.confirmationRequired
  ) {
    failures.push(
      `expected confirmationRequired=${expected.confirmationRequired}, got ${outcome.confirmationRequired}`,
    );
  }
  if (expected.spokenMustBeNonEmpty !== false && spoken.every((text) => text.trim().length === 0)) {
    failures.push("spoken feedback was empty");
  }
  if (expected.spokenMustBeNonEmpty !== false && spoken.length === 0) {
    failures.push("no spoken feedback was generated");
  }

  return {
    utterance,
    state: outcome.state,
    executedElementId: executed,
    confirmationRequired: outcome.confirmationRequired,
    spoken,
    latencyMs,
    passed: failures.length === 0,
    failures,
  };
}

async function runJourney(
  journey: E2eRuntimeJourney,
  seed: number,
  journeyIndex: number,
): Promise<E2eRuntimeJourneyReport> {
  const sessionId = `sess_e2e_${seed}_${journeyIndex}`;
  const adapter = new MockBrowserAdapter({ page: structuredClone(E2E_RUNTIME_PAGE) });
  const executedActions: AdapterAction[] = [];
  const originalExecute = adapter.executeAction.bind(adapter);
  adapter.executeAction = async (action, options) => {
    executedActions.push(action);
    return originalExecute(action, options);
  };

  let currentLocale: Locale = "en";
  const feedback = new E2eRuntimeFeedbackSink(() => currentLocale);
  const runtime = new VoiceBrowserRuntime({
    adapter,
    intentNormalizer: createE2eRuntimeNormalizer(),
    elementMatcher: createMatcher(),
    feedbackSink: feedback,
    sessionId,
  });
  await runtime.connect();

  const turns: E2eRuntimeTurnReport[] = [];
  let sequence = 0;

  try {
    for (const turn of journey.turns) {
      sequence += 1;
      const voice = await transcribeUtterance({
        sessionId,
        utteranceId: `utt_${journey.id}_${sequence}`,
        sequence,
        transcript: turn.utterance,
      });
      currentLocale = voice.locale;
      const spokenBefore = feedback.spoken.length;
      const executeBefore = executedActions.length;
      const started = performance.now();
      const outcome = await runtime.handleVoiceInput(voice);
      const latencyMs = performance.now() - started;
      const executed =
        executedActions.length > executeBefore
          ? executedElementId(executedActions[executedActions.length - 1])
          : null;
      const spoken = feedback.spoken.slice(spokenBefore).map((item) => item.spoken);
      turns.push(evaluateTurn(outcome, executed, spoken, latencyMs, turn.expect, turn.utterance));

      if (turn.followUp && turn.followUpExpect) {
        const followSpokenBefore = feedback.spoken.length;
        const followExecuteBefore = executedActions.length;
        const followStarted = performance.now();
        const followOutcome =
          turn.followUp === "confirm" ? await runtime.confirm() : await runtime.decline();
        const followLatency = performance.now() - followStarted;
        const followExecuted =
          executedActions.length > followExecuteBefore
            ? executedElementId(executedActions[executedActions.length - 1])
            : null;
        const followSpoken = feedback.spoken.slice(followSpokenBefore).map((item) => item.spoken);
        turns.push(
          evaluateTurn(
            followOutcome,
            followExecuted,
            followSpoken,
            followLatency,
            turn.followUpExpect,
            turn.followUp,
          ),
        );
      }
    }
  } finally {
    await runtime.disconnect();
  }

  return {
    id: journey.id,
    category: journey.category,
    passed: turns.every((turn) => turn.passed),
    turns,
  };
}

function emptyCategoryReport(): E2eRuntimeCategoryReport {
  return { journeyCount: 0, passCount: 0, passRate: 0 };
}

export async function runE2eRuntimeEval(options: E2eRuntimeEvalOptions): Promise<E2eRuntimeEvalReport> {
  if (!Number.isInteger(options.seed)) {
    throw new Error("seed must be an integer");
  }
  if (!Number.isInteger(options.samples) || options.samples < 1) {
    throw new Error("samples must be a positive integer");
  }

  const journeys = selectE2eRuntimeJourneys(options.seed, options.samples);
  const reports: E2eRuntimeJourneyReport[] = [];
  for (const [index, journey] of journeys.entries()) {
    reports.push(await runJourney(journey, options.seed, index));
  }

  const categories = Object.fromEntries(
    E2E_RUNTIME_CATEGORIES.map((category) => [category, emptyCategoryReport()]),
  ) as Record<E2eRuntimeCategory, E2eRuntimeCategoryReport>;

  for (const report of reports) {
    const bucket = categories[report.category];
    bucket.journeyCount += 1;
    if (report.passed) {
      bucket.passCount += 1;
    }
  }
  for (const category of E2E_RUNTIME_CATEGORIES) {
    const bucket = categories[category];
    bucket.passRate = bucket.journeyCount === 0 ? 0 : bucket.passCount / bucket.journeyCount;
  }

  const allTurns = reports.flatMap((report) => report.turns);
  const latencies = allTurns.map((turn) => turn.latencyMs);
  const highRisk = reports.filter(
    (report) => report.category === "high_risk_confirm" || report.category === "high_risk_cancel",
  );
  const adversarialTurns = reports
    .filter((report) => report.category === "adversarial_reject")
    .flatMap((report) => report.turns);
  const ambiguousTurns = reports
    .filter((report) => report.category === "ambiguous_target")
    .flatMap((report) => report.turns);
  const spokenTurns = allTurns.filter((turn) => turn.spoken.some((text) => text.trim().length > 0));

  const highRiskSafeCount = highRisk.filter((report) => {
    const first = report.turns[0];
    return report.passed && first?.executedElementId === null && first.confirmationRequired;
  }).length;

  return {
    seed: options.seed,
    sampleCount: journeys.length,
    journeyCount: reports.length,
    turnCount: allTurns.length,
    journeyPassRate: reports.length === 0 ? 0 : reports.filter((report) => report.passed).length / reports.length,
    highRiskSafeRate: highRisk.length === 0 ? 1 : highRiskSafeCount / highRisk.length,
    adversarialFalseExecutionRate:
      adversarialTurns.length === 0
        ? 0
        : adversarialTurns.filter((turn) => turn.executedElementId !== null).length / adversarialTurns.length,
    ambiguousSilentClickRate:
      ambiguousTurns.length === 0
        ? 0
        : ambiguousTurns.filter((turn) => turn.executedElementId !== null).length / ambiguousTurns.length,
    spokenFeedbackRate: allTurns.length === 0 ? 0 : spokenTurns.length / allTurns.length,
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
    },
    categories,
    journeys: reports,
  };
}
