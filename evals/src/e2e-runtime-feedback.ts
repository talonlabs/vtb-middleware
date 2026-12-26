import type { Locale } from "@talonlabs/protocol";
import type { FeedbackEvent, FeedbackSink, PluginContext } from "@talonlabs/core";
import { FeedbackGenerator, InMemorySpeechOutputQueue } from "@talonlabs/feedback";

export interface SpokenFeedbackRecord {
  eventType: FeedbackEvent["type"];
  spoken: string;
  locale: Locale;
}

export class E2eRuntimeFeedbackSink implements FeedbackSink {
  readonly events: FeedbackEvent[] = [];
  readonly spoken: SpokenFeedbackRecord[] = [];
  private readonly generator = new FeedbackGenerator();
  private readonly queue = new InMemorySpeechOutputQueue({ autoAdvance: true });

  constructor(private readonly localeFor: () => Locale) {}

  async emit(event: FeedbackEvent, _context: PluginContext): Promise<void> {
    this.events.push(event);
    const locale = this.localeFor();
    const spoken = this.speak(event, locale);
    if (spoken) {
      this.spoken.push({ eventType: event.type, spoken, locale });
      this.queue.enqueue({
        id: `speech_${this.spoken.length}`,
        text: spoken,
        locale,
      });
    }
  }

  spokenTexts(): string[] {
    return this.spoken.map((item) => item.spoken);
  }

  private speak(event: FeedbackEvent, locale: Locale): string | null {
    if (event.type === "state") {
      return null;
    }
    if (event.type === "confirmation_required") {
      return this.generator.fromEnvelope(event.envelope, {
        locale,
        action: event.intent.action,
        targetLabel: event.envelope.selectedCandidate?.crossLingual.matchedText,
      }).spoken;
    }
    if (event.type === "completed") {
      return this.generator.fromActionResult(event.result, {
        locale,
        action: undefined,
        targetLabel: undefined,
      }).spoken;
    }
    if (event.type === "rejected") {
      return this.generator.generate({
        locale,
        envelope: event.envelope ?? undefined,
        result: event.result,
      }).spoken;
    }
    if (event.type === "canceled" || event.type === "errored") {
      return this.generator.fromActionResult(event.result, { locale }).spoken;
    }
    return null;
  }
}
