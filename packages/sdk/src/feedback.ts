import { FeedbackGenerator, type StructuredUiFeedback } from "@talonlabs/feedback";
import type { Locale } from "@talonlabs/protocol";
import type { FeedbackEvent, FeedbackSink, PluginContext, RuntimeLifecycleState } from "@talonlabs/core";

export class SdkFeedbackSink implements FeedbackSink {
  readonly events: FeedbackEvent[] = [];
  readonly spoken: StructuredUiFeedback[] = [];
  private readonly generator = new FeedbackGenerator();
  private locale: Locale = "en";

  setLocale(locale: Locale): void {
    this.locale = locale;
  }

  lastSpoken(): StructuredUiFeedback | null {
    return this.spoken.at(-1) ?? null;
  }

  async emit(event: FeedbackEvent, _context: PluginContext): Promise<void> {
    this.events.push(event);
    if (event.type === "confirmation_required") {
      this.spoken.push(
        this.generator.fromEnvelope(event.envelope, {
          locale: this.locale,
          action: event.intent.action,
          targetLabel: event.intent.target?.normalized,
        }),
      );
      return;
    }
    if (event.type === "completed" || event.type === "canceled" || event.type === "errored") {
      this.spoken.push(this.generator.fromActionResult(event.result, { locale: this.locale }));
      return;
    }
    if (event.type === "rejected") {
      this.spoken.push(
        this.generator.generate({
          locale: this.locale,
          envelope: event.envelope ?? undefined,
          result: event.result,
        }),
      );
    }
  }
}

export interface FeedbackObserverHooks {
  onFeedback?: (feedback: StructuredUiFeedback) => void;
  onSpeech?: (spoken: string, feedback: StructuredUiFeedback) => void;
  onStateChange?: (state: RuntimeLifecycleState, previous: RuntimeLifecycleState | null) => void;
}

export class ObservingFeedbackSink implements FeedbackSink {
  private previousState: RuntimeLifecycleState | null = null;

  constructor(
    private readonly inner: FeedbackSink,
    private readonly spokenSink: SdkFeedbackSink,
    private readonly hooks: FeedbackObserverHooks,
  ) {}

  setLocale(locale: Locale): void {
    this.spokenSink.setLocale(locale);
    const maybe = this.inner as FeedbackSink & { setLocale?: (locale: Locale) => void };
    maybe.setLocale?.(locale);
  }

  async emit(event: FeedbackEvent, context: PluginContext): Promise<void> {
    await this.inner.emit(event, context);
    if (this.inner !== this.spokenSink) {
      await this.spokenSink.emit(event, context);
    }

    if (event.type === "state") {
      this.hooks.onStateChange?.(event.state, this.previousState);
      this.previousState = event.state;
    }
  }
}
