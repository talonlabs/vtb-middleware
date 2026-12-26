import { extractSnapshot } from "@talonlabs/dom-extractor";
import { matchIntent } from "@talonlabs/matcher";
import {
  FeedbackGenerator,
  InMemorySpeechOutputQueue,
  type StructuredUiFeedback,
} from "@talonlabs/feedback";
import {
  findForbiddenPiiInPayload,
  type ActionResult,
  type ConfidenceEnvelope,
  type Locale,
  type TelemetryEvent,
  type VoiceInput,
} from "@talonlabs/protocol";
import type {
  ElementMatcher,
  FeedbackEvent,
  FeedbackSink,
  IntentNormalizer,
  PluginContext,
  TelemetrySink,
} from "@talonlabs/core";
import { pageStateToRawCapture } from "../extract/html-to-raw.ts";
import type { AppPageState } from "../app/model.ts";
import { createLocalIntentNormalizer } from "./local-normalizer.ts";
import { SessionTelemetryStore, toRedactedTelemetryEvent } from "./telemetry.ts";

export interface LocalOrchestrator {
  startSession(sessionId: string): void;
  planTurn(input: VoiceInput): Promise<IntentIRLike>;
  ingestSnapshot(snapshot: unknown): void;
  recordDecision(envelope: ConfidenceEnvelope): void;
  recordResult(result: ActionResult): void;
}

type IntentIRLike = Awaited<ReturnType<IntentNormalizer["normalize"]>>;

export interface PipelinePlugins {
  orchestrator: LocalOrchestrator;
  intentNormalizer: IntentNormalizer;
  elementMatcher: ElementMatcher;
  feedbackSink: FeedbackSink & {
    events: FeedbackEvent[];
    spoken: StructuredUiFeedback[];
    queue: InMemorySpeechOutputQueue;
  };
  telemetrySink: TelemetrySink & {
    store: SessionTelemetryStore;
    rawEvents: TelemetryEvent[];
  };
  lastExtractedNames: string[];
}

export function createPipelinePlugins(options: {
  sessionId: string;
  page: AppPageState;
  localeHint?: () => Locale;
}): PipelinePlugins {
  const normalizer = createLocalIntentNormalizer();
  const orchestrator: LocalOrchestrator = {
    startSession() {
      return;
    },
    planTurn(input) {
      return normalizer.normalize(input, {
        sessionId: input.sessionId,
        utteranceId: input.utteranceId,
        signal: new AbortController().signal,
      });
    },
    ingestSnapshot() {
      return;
    },
    recordDecision() {
      return;
    },
    recordResult() {
      return;
    },
  };
  orchestrator.startSession(options.sessionId);

  const lastExtractedNames: string[] = [];
  const generator = new FeedbackGenerator();
  const queue = new InMemorySpeechOutputQueue({ autoAdvance: true });
  const spoken: StructuredUiFeedback[] = [];
  const events: FeedbackEvent[] = [];
  let currentLocale: Locale = "en";

  const intentNormalizer: IntentNormalizer = {
    async normalize(input: VoiceInput, context: PluginContext) {
      currentLocale = input.locale;
      return orchestrator.planTurn(input).then((intent) => {
        void context;
        return intent;
      });
    },
  };

  const elementMatcher: ElementMatcher = {
    async match(intent, snapshot) {
      const extracted = extractSnapshot(
        pageStateToRawCapture(options.page, snapshot.sessionId, `${snapshot.snapshotId}_dx`),
      );
      lastExtractedNames.splice(
        0,
        lastExtractedNames.length,
        ...extracted.elements.map((element) => element.accessibleName),
      );
      orchestrator.ingestSnapshot(snapshot);
      const envelope = matchIntent(intent, snapshot);
      orchestrator.recordDecision(envelope);
      return envelope;
    },
  };

  const feedbackSink: PipelinePlugins["feedbackSink"] = {
    events,
    spoken,
    queue,
    async emit(event: FeedbackEvent) {
      events.push(event);
      const locale = options.localeHint?.() ?? currentLocale;
      if (event.type === "confirmation_required") {
        const feedback = generator.fromEnvelope(event.envelope, {
          locale,
          action: event.intent.action,
          targetLabel: event.intent.target?.normalized,
        });
        spoken.push(feedback);
        queue.enqueue({ id: `fb_${spoken.length}`, text: feedback.spoken, locale });
        return;
      }
      if (event.type === "completed") {
        const feedback = generator.fromActionResult(event.result, { locale });
        spoken.push(feedback);
        queue.enqueue({ id: `fb_${spoken.length}`, text: feedback.spoken, locale });
        return;
      }
      if (event.type === "rejected") {
        const feedback = generator.generate({
          locale,
          envelope: event.envelope ?? undefined,
          result: event.result,
        });
        spoken.push(feedback);
        queue.enqueue({ id: `fb_${spoken.length}`, text: feedback.spoken, locale });
        return;
      }
      if (event.type === "canceled" || event.type === "errored") {
        const feedback = generator.fromActionResult(event.result, { locale });
        spoken.push(feedback);
        queue.enqueue({ id: `fb_${spoken.length}`, text: feedback.spoken, locale });
      }
    },
  };

  const store = new SessionTelemetryStore();
  const rawEvents: TelemetryEvent[] = [];
  const telemetrySink: PipelinePlugins["telemetrySink"] = {
    store,
    rawEvents,
    async emit(event: TelemetryEvent, context: PluginContext) {
      const redacted = toRedactedTelemetryEvent(event, event.redactedUtterance);
      if (findForbiddenPiiInPayload(redacted).length > 0) {
        throw new Error("PII leak detected in telemetry sink.");
      }
      store.appendValidated(redacted);
      rawEvents.push(redacted);
      void context;
    },
  };

  return {
    orchestrator,
    intentNormalizer,
    elementMatcher,
    feedbackSink,
    telemetrySink,
    lastExtractedNames,
  };
}
