import type {
  ElementMatcher,
  FeedbackSink,
  IntentNormalizer,
  TelemetrySink,
} from "./types.js";
import { RuntimeError } from "./errors.js";

export class PluginRegistry {
  private intentNormalizer: IntentNormalizer | undefined;
  private elementMatcher: ElementMatcher | undefined;
  private feedbackSink: FeedbackSink | undefined;
  private telemetrySink: TelemetrySink | undefined;

  registerIntentNormalizer(plugin: IntentNormalizer): this {
    this.intentNormalizer = plugin;
    return this;
  }

  registerElementMatcher(plugin: ElementMatcher): this {
    this.elementMatcher = plugin;
    return this;
  }

  registerFeedbackSink(plugin: FeedbackSink): this {
    this.feedbackSink = plugin;
    return this;
  }

  registerTelemetrySink(plugin: TelemetrySink): this {
    this.telemetrySink = plugin;
    return this;
  }

  requireIntentNormalizer(): IntentNormalizer {
    if (!this.intentNormalizer) {
      throw new RuntimeError("MISSING_PLUGIN", "IntentNormalizer is not registered.");
    }
    return this.intentNormalizer;
  }

  requireElementMatcher(): ElementMatcher {
    if (!this.elementMatcher) {
      throw new RuntimeError("MISSING_PLUGIN", "ElementMatcher is not registered.");
    }
    return this.elementMatcher;
  }

  requireFeedbackSink(): FeedbackSink {
    if (!this.feedbackSink) {
      throw new RuntimeError("MISSING_PLUGIN", "FeedbackSink is not registered.");
    }
    return this.feedbackSink;
  }

  getTelemetrySink(): TelemetrySink | undefined {
    return this.telemetrySink;
  }
}
