import { describe, expect, it, vi } from "vitest";
import { PluginRegistry, VoiceBrowserRuntime } from "../src/index.ts";
import {
  RecordingFeedbackSink,
  clickSubmitIntent,
  connectedMockAdapter,
  createMatcher,
  createNormalizer,
  executeEnvelope,
  validVoiceInput,
} from "./helpers.ts";

describe("PluginRegistry", () => {
  it("wires registered plugins into VoiceBrowserRuntime", async () => {
    const adapter = await connectedMockAdapter();
    const executeSpy = vi.spyOn(adapter, "executeAction");
    const registry = new PluginRegistry();
    registry.registerIntentNormalizer(createNormalizer(clickSubmitIntent()));
    registry.registerElementMatcher(createMatcher(executeEnvelope()));
    registry.registerFeedbackSink(new RecordingFeedbackSink());

    const runtime = VoiceBrowserRuntime.fromRegistry(registry, { adapter });
    const outcome = await runtime.handleVoiceInput(validVoiceInput());

    expect(outcome.state).toBe("completed");
    expect(executeSpy).toHaveBeenCalledTimes(1);
  });

  it("throws when required plugins are missing", () => {
    const registry = new PluginRegistry();
    expect(() => registry.requireIntentNormalizer()).toThrow(/IntentNormalizer/);
  });
});
