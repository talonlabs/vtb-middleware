import { parseVoiceInput } from "@talonlabs/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BARGE_IN_BUDGET_MS,
  DEFAULT_SILENCE_TIMEOUT_MS,
  MockAsrProvider,
  VoiceTurnController,
  type VoiceInput,
} from "../src/index.ts";
import {
  EN_CLICK_SUBMIT,
  EN_PARTIAL_PREFIX,
  MIXED_CLICK_SUBMIT,
  ZH_CLICK_LOGIN,
  ZH_PARTIAL_PREFIX,
} from "./fixtures.ts";

function collectInputs(controller: VoiceTurnController): VoiceInput[] {
  const inputs: VoiceInput[] = [];
  controller.onVoiceInput((input) => {
    inputs.push(input);
  });
  return inputs;
}

describe("VoiceTurnController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("emits streaming then final English VoiceInput after silence-based turn end", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({
      sessionId: "sess_en",
      asr,
      silenceTimeoutMs: DEFAULT_SILENCE_TIMEOUT_MS,
    });
    const inputs = collectInputs(controller);
    await controller.start();

    controller.pushVadFrame({ energy: 0.9, timestampMs: Date.now() });
    asr.emitPartial(EN_PARTIAL_PREFIX);
    asr.emitPartial(EN_CLICK_SUBMIT);

    expect(inputs).toHaveLength(2);
    expect(inputs.every((input) => input.kind === "streaming")).toBe(true);
    expect(parseVoiceInput(inputs[0]).locale).toBe("en");
    expect(inputs[1]?.transcript.raw).toBe(EN_CLICK_SUBMIT);

    controller.pushVadFrame({ energy: 0.01, timestampMs: Date.now() });
    await vi.advanceTimersByTimeAsync(DEFAULT_SILENCE_TIMEOUT_MS - 1);
    expect(inputs.filter((input) => input.kind === "final")).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    const finals = inputs.filter((input) => input.kind === "final");
    expect(finals).toHaveLength(1);
    const finalInput = parseVoiceInput(finals[0]);
    expect(finalInput.transcript.raw).toBe(EN_CLICK_SUBMIT);
    expect(finalInput.locale).toBe("en");
    expect(finalInput.bargeIn.active).toBe(false);
    expect(finalInput.sequence).toBeGreaterThan(inputs[0]?.sequence ?? 0);

    await controller.stop();
    await asr.close();
  });

  it("emits a valid Chinese final VoiceInput", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_zh", asr });
    const inputs = collectInputs(controller);
    await controller.start();

    controller.pushVadFrame({ energy: 0.8, timestampMs: Date.now() });
    asr.emitPartial(ZH_PARTIAL_PREFIX);
    asr.emitFinal(ZH_CLICK_LOGIN);

    const finalInput = parseVoiceInput(inputs.find((input) => input.kind === "final"));
    expect(finalInput.locale).toBe("zh");
    expect(finalInput.language.detectedLanguages).toEqual(["zh"]);
    expect(finalInput.transcript.raw).toBe(ZH_CLICK_LOGIN);
    expect(finalInput.language.codeSwitching).toBe(false);

    await controller.stop();
    await asr.close();
  });

  it("emits a valid mixed code-switching VoiceInput", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_mixed", asr });
    const inputs = collectInputs(controller);
    await controller.start();

    controller.pushVadFrame({ energy: 0.85, timestampMs: Date.now() });
    asr.emitPartial(MIXED_CLICK_SUBMIT);
    asr.emitFinal(MIXED_CLICK_SUBMIT);

    const streaming = parseVoiceInput(inputs.find((input) => input.kind === "streaming"));
    const finalInput = parseVoiceInput(inputs.find((input) => input.kind === "final"));
    expect(streaming.locale).toBe("mixed");
    expect(finalInput.locale).toBe("mixed");
    expect(finalInput.language.codeSwitching).toBe(true);
    expect(finalInput.language.detectedLanguages).toEqual(["zh", "en"]);
    expect(finalInput.transcript.raw).toBe(MIXED_CLICK_SUBMIT);

    await controller.stop();
    await asr.close();
  });

  it("finalizes immediately when the ASR provider emits a final transcript", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_asr_final", asr });
    const inputs = collectInputs(controller);
    await controller.start();

    controller.pushVadFrame({ energy: 0.9, timestampMs: Date.now() });
    asr.emitFinal(EN_CLICK_SUBMIT);

    expect(inputs.some((input) => input.kind === "final")).toBe(true);
    await vi.advanceTimersByTimeAsync(DEFAULT_SILENCE_TIMEOUT_MS);
    expect(inputs.filter((input) => input.kind === "final")).toHaveLength(1);

    await controller.stop();
    await asr.close();
  });

  it("increments sequence numbers across streaming and final events", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_seq", asr });
    const inputs = collectInputs(controller);
    await controller.start();

    controller.pushVadFrame({ energy: 0.9, timestampMs: Date.now() });
    asr.emitPartial(EN_PARTIAL_PREFIX);
    asr.emitFinal(EN_CLICK_SUBMIT);

    const sequences = inputs.map((input) => input.sequence);
    expect(sequences).toEqual([...sequences].sort((a, b) => a - b));
    expect(new Set(sequences).size).toBe(sequences.length);
    for (const input of inputs) {
      parseVoiceInput(input);
    }

    await controller.stop();
    await asr.close();
  });
});

describe("VoiceTurnController barge-in", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts the active action immediately when speech arrives during execution", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({
      sessionId: "sess_barge_action",
      asr,
      bargeInBudgetMs: BARGE_IN_BUDGET_MS,
    });
    const bargeIns: Array<{ reason: string; latencyMs: number; withinBudget: boolean }> = [];
    controller.onBargeIn((event) => {
      bargeIns.push(event);
    });
    const inputs = collectInputs(controller);
    await controller.start();

    const abortController = controller.beginAction();
    expect(abortController.signal.aborted).toBe(false);

    const startedAt = Date.now();
    controller.pushVadFrame({ energy: 0.95, timestampMs: startedAt });

    expect(abortController.signal.aborted).toBe(true);
    expect(Date.now() - startedAt).toBeLessThanOrEqual(BARGE_IN_BUDGET_MS);
    expect(bargeIns).toHaveLength(1);
    expect(bargeIns[0]?.reason).toBe("user_speech");
    expect(bargeIns[0]?.withinBudget).toBe(true);
    expect(bargeIns[0]?.latencyMs).toBeLessThanOrEqual(BARGE_IN_BUDGET_MS);

    const bargeInput = inputs.find((input) => input.bargeIn.active);
    expect(bargeInput).toBeDefined();
    expect(parseVoiceInput(bargeInput).bargeIn.reason).toBe("user_speech");

    await controller.stop();
    await asr.close();
  });

  it("aborts and signals barge-in when speech arrives during TTS playback", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_barge_tts", asr });
    const bargeIns: string[] = [];
    controller.onBargeIn((event) => {
      bargeIns.push(event.reason);
    });
    await controller.start();

    const abortController = controller.beginAction();
    controller.setActivity({ ttsActive: true, actionActive: true });

    asr.emitPartial(EN_PARTIAL_PREFIX);

    expect(abortController.signal.aborted).toBe(true);
    expect(bargeIns).toEqual(["user_speech"]);

    await controller.stop();
    await asr.close();
  });

  it("does not barge in when no action or TTS is active", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_no_barge", asr });
    const bargeIns: unknown[] = [];
    controller.onBargeIn((event) => {
      bargeIns.push(event);
    });
    await controller.start();

    controller.pushVadFrame({ energy: 0.9, timestampMs: Date.now() });
    asr.emitPartial(EN_PARTIAL_PREFIX);

    expect(bargeIns).toEqual([]);

    await controller.stop();
    await asr.close();
  });

  it("supports explicit cancel and timeout barge-in reasons", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_cancel", asr });
    const reasons: string[] = [];
    controller.onBargeIn((event) => {
      reasons.push(event.reason);
    });
    await controller.start();

    const first = controller.beginAction();
    controller.cancel("explicit_cancel");
    expect(first.signal.aborted).toBe(true);

    const second = controller.beginAction();
    controller.cancel("timeout");
    expect(second.signal.aborted).toBe(true);
    expect(reasons).toEqual(["explicit_cancel", "timeout"]);

    await controller.stop();
    await asr.close();
  });

  it("starts a new utterance after barge-in so the interrupting command can complete", async () => {
    vi.useFakeTimers();
    const asr = new MockAsrProvider();
    const controller = new VoiceTurnController({ sessionId: "sess_barge_new_turn", asr });
    const inputs = collectInputs(controller);
    await controller.start();

    controller.beginAction();
    controller.setActivity({ ttsActive: true });
    controller.pushVadFrame({ energy: 0.9, timestampMs: Date.now() });
    asr.emitFinal(EN_CLICK_SUBMIT);

    const finals = inputs.filter((input) => input.kind === "final");
    expect(finals).toHaveLength(1);
    expect(parseVoiceInput(finals[0]).transcript.raw).toBe(EN_CLICK_SUBMIT);

    await controller.stop();
    await asr.close();
  });
});
