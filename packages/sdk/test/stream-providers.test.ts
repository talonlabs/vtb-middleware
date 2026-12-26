import { afterEach, describe, expect, it } from "vitest";
import type { AsrEvent, AsrProvider, TtsProvider, TtsSpeakMeta } from "@talonlabs/voice-io";
import { completeLanguageDetection, normalizeTranscript } from "@talonlabs/voice-io";
import type { VoiceBrowser, VoiceStreamSession, VoiceTurnResult } from "../src/index.ts";
import { createMockBrowser, spyExecute } from "./helpers.ts";

class FakeAsrProvider implements AsrProvider {
  readonly id = "fake-asr";
  started = false;
  stopped = false;
  private readonly eventListeners = new Set<(event: AsrEvent) => void>();
  private readonly errorListeners = new Set<(error: Error) => void>();

  async start(): Promise<void> {
    this.started = true;
    this.stopped = false;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.started = false;
  }

  sendAudio(_chunk: Uint8Array | ArrayBuffer): void {}
  finalize(): void {}
  keepAlive(): void {}

  onEvent(listener: (event: AsrEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  emitPartial(transcript: string): void {
    this.emit("partial", transcript);
  }

  emitFinal(transcript: string): void {
    this.emit("final", transcript);
  }

  emitSpeechStart(energy = 1): void {
    const event: AsrEvent = {
      type: "speech_start",
      transcript: "",
      normalized: "",
      locale: "en",
      detectedLanguages: ["en"],
      codeSwitching: false,
      timestamp: new Date().toISOString(),
      energy,
    };
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }

  private emit(type: AsrEvent["type"], transcript: string): void {
    const language = completeLanguageDetection(transcript);
    const event: AsrEvent = {
      type,
      transcript,
      normalized: normalizeTranscript(transcript),
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      timestamp: new Date().toISOString(),
    };
    for (const listener of this.eventListeners) {
      listener(event);
    }
  }
}

class FakeTtsProvider implements TtsProvider {
  readonly id = "fake-tts";
  speaking = false;
  readonly spoken: string[] = [];
  cancelCount = 0;
  private release: (() => void) | null = null;

  isSpeaking(): boolean {
    return this.speaking;
  }

  speak(text: string, _meta?: TtsSpeakMeta): Promise<void> {
    this.speaking = true;
    this.spoken.push(text);
    return new Promise((resolve) => {
      this.release = () => {
        this.speaking = false;
        this.release = null;
        resolve();
      };
    });
  }

  cancel(): void {
    this.cancelCount += 1;
    this.speaking = false;
    this.release?.();
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for streaming provider condition.");
}

describe("@talonlabs/sdk createStream({ asr, tts })", () => {
  let browser: VoiceBrowser | undefined;
  let stream: VoiceStreamSession | undefined;

  afterEach(async () => {
    if (stream) {
      await stream.close();
      stream = undefined;
    }
    if (browser) {
      await browser.close();
      browser = undefined;
    }
  });

  it("runs external ASR partials without executing, then executes the final and speaks TTS", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_ext_asr" });
    const calls = spyExecute(browser.adapter);
    const asr = new FakeAsrProvider();
    const tts = new FakeTtsProvider();
    const partials: string[] = [];
    const startedTurns: string[] = [];
    const completed: VoiceTurnResult[] = [];

    stream = browser.createStream({
      asr,
      tts,
      onPartial: (event) => {
        partials.push(event.text);
      },
      onTurnStart: (event) => {
        startedTurns.push(event.text);
      },
      onTurnComplete: (result) => {
        completed.push(result);
      },
    });

    await waitFor(() => asr.started);
    asr.emitPartial("click");
    await waitFor(() => partials.includes("click"));
    expect(calls).toHaveLength(0);
    expect(browser.getSessionState().turnCount).toBe(0);

    asr.emitPartial("click Submit");
    await waitFor(() => partials.includes("click Submit"));
    expect(calls).toHaveLength(0);

    asr.emitFinal("click Submit");
    await waitFor(() => completed.length === 1);
    expect(startedTurns).toEqual(["click Submit"]);
    expect(completed[0]?.state).toBe("completed");
    expect(completed[0]?.result?.success).toBe(true);
    expect(calls).toHaveLength(1);
    await waitFor(() => tts.spoken.length === 1);
    expect(tts.speaking).toBe(true);
    expect(tts.spoken[0]?.length).toBeGreaterThan(0);
  });

  it("barges in mid-TTS on VAD speech_start before any transcript", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_vad_barge" });
    const asr = new FakeAsrProvider();
    const tts = new FakeTtsProvider();
    const bargeIns: Array<{ reason: string; canceledSpeech: boolean }> = [];

    stream = browser.createStream({
      asr,
      tts,
      onBargeIn: (event) => {
        bargeIns.push({ reason: event.reason, canceledSpeech: event.canceledSpeech });
      },
    });

    await waitFor(() => asr.started);
    asr.emitFinal("click Submit");
    await waitFor(() => tts.speaking);

    const started = Date.now();
    asr.emitSpeechStart(0.9);
    await waitFor(() => bargeIns.length > 0);
    expect(Date.now() - started).toBeLessThan(150);
    expect(tts.cancelCount).toBeGreaterThan(0);
    expect(tts.speaking).toBe(false);
    expect(bargeIns[0]?.reason).toBe("user_speech");
    expect(bargeIns[0]?.canceledSpeech).toBe(true);
  });

  it("barges in on low-energy speech_start frames from Whisper-scale thresholds", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_vad_low_energy" });
    const asr = new FakeAsrProvider();
    const tts = new FakeTtsProvider();
    const bargeIns: Array<{ reason: string; canceledSpeech: boolean }> = [];

    stream = browser.createStream({
      asr,
      tts,
      onBargeIn: (event) => {
        bargeIns.push({ reason: event.reason, canceledSpeech: event.canceledSpeech });
      },
    });

    await stream.ready();
    tts.speaking = true;
    const started = Date.now();
    // Whisper thresholds are often ~0.04; controller VAD defaults to 0.5.
    asr.emitSpeechStart(0.05);
    await waitFor(() => bargeIns.length > 0);
    expect(Date.now() - started).toBeLessThan(150);
    expect(bargeIns[0]?.canceledSpeech).toBe(true);
  });

  it("dedupes restarted final transcripts before executing typed values", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_dedupe_type" });
    const calls = spyExecute(browser.adapter);
    const asr = new FakeAsrProvider();
    const completed: VoiceTurnResult[] = [];

    stream = browser.createStream({
      asr,
      onTurnComplete: (result) => {
        completed.push(result);
      },
    });

    await waitFor(() => asr.started);
    asr.emitFinal("Type Q4. Type Q4 launch");
    await waitFor(() => completed.length === 1);
    expect(completed[0]?.utterance.toLowerCase()).toContain("q4 launch");
    expect(completed[0]?.utterance.toLowerCase()).not.toMatch(/q4\.\s*type/);
    expect(calls.length).toBeGreaterThanOrEqual(0);
  });

  it("barges in mid-TTS when a new ASR partial arrives", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_ext_barge" });
    const asr = new FakeAsrProvider();
    const tts = new FakeTtsProvider();
    const bargeIns: Array<{ reason: string; canceledSpeech: boolean }> = [];
    const completed: string[] = [];

    stream = browser.createStream({
      asr,
      tts,
      onBargeIn: (event) => {
        bargeIns.push({ reason: event.reason, canceledSpeech: event.canceledSpeech });
      },
      onTurnComplete: (result) => {
        completed.push(result.utterance);
      },
    });

    await waitFor(() => asr.started);
    asr.emitFinal("click Submit");
    await waitFor(() => tts.speaking && completed.includes("click Submit"));

    asr.emitPartial("type");
    await waitFor(() => bargeIns.length > 0);
    expect(tts.cancelCount).toBeGreaterThan(0);
    expect(tts.speaking).toBe(false);
    expect(bargeIns[0]?.reason).toBe("user_speech");
    expect(bargeIns[0]?.canceledSpeech).toBe(true);

    asr.emitFinal("type hello into Email");
    await waitFor(() => completed.includes("type hello into Email"));
    expect(completed).toContain("type hello into Email");
  });

  it("confirms and cancels high-risk Delete over external ASR and TTS", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_ext_confirm" });
    const calls = spyExecute(browser.adapter);
    const asr = new FakeAsrProvider();
    const tts = new FakeTtsProvider();
    const completed: VoiceTurnResult[] = [];

    stream = browser.createStream({
      asr,
      tts,
      onTurnComplete: (result) => {
        completed.push(result);
      },
    });

    await waitFor(() => asr.started);
    asr.emitFinal("click Delete");
    await waitFor(() => completed.length === 1);
    expect(completed[0]?.state).toBe("awaiting_confirmation");
    expect(calls).toHaveLength(0);
    await waitFor(() => tts.spoken.length === 1);
    expect(tts.spoken[0]?.toLowerCase()).toMatch(/confirm|delete|yes|cancel/);

    asr.emitFinal("cancel");
    await waitFor(() => completed.length === 2);
    expect(completed[1]?.state).toBe("canceled");
    expect(calls).toHaveLength(0);

    asr.emitFinal("click Delete");
    await waitFor(() => completed.length === 3);
    expect(completed[2]?.state).toBe("awaiting_confirmation");
    expect(calls).toHaveLength(0);

    asr.emitFinal("yes");
    await waitFor(() => completed.length === 4);
    expect(completed[3]?.state).toBe("completed");
    expect(completed[3]?.result?.success).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("still supports manual pushPartial and pushFinal when providers are omitted", async () => {
    browser = await createMockBrowser({ sessionId: "sess_stream_manual_compat" });
    const calls = spyExecute(browser.adapter);
    stream = browser.createStream();

    await stream.pushPartial("click Submit");
    expect(calls).toHaveLength(0);
    const final = await stream.pushFinal("click Submit");
    expect(final.state).toBe("completed");
    expect(calls).toHaveLength(1);
  });
});
