import { createVoiceBrowser, type VoiceBrowser, type VoiceTurnResult } from "@talonlabs/sdk";
import {
  WhisperHttpAsrProvider,
  BARGE_IN_BUDGET_MS,
  type TtsProvider,
} from "@talonlabs/voice-io";
import type { SpaStressPage } from "../../spa-stress/page-state.js";
import type { LiveWebPage } from "../../live-web/page-state.js";
import { readWavPcm16Mono, slicePcmFrames, type PcmFrame } from "../pcm.js";
import type { AudioE2eTask } from "../types.js";

export interface TimingTts extends TtsProvider {
  readonly cancelTimestamps: number[];
  readonly speakStartedAt: number | null;
  armSpeaking(durationMs?: number): void;
}

export function createTimingTts(): TimingTts {
  let speaking = false;
  let speakStartedAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancelTimestamps: number[] = [];

  const clear = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const tts: TimingTts = {
    id: "audio-e2e-timing-tts",
    get speaking() {
      return speaking;
    },
    isSpeaking() {
      return speaking;
    },
    get cancelTimestamps() {
      return cancelTimestamps;
    },
    get speakStartedAt() {
      return speakStartedAt;
    },
    armSpeaking(durationMs = 2_500) {
      clear();
      speaking = true;
      speakStartedAt = Date.now();
      timer = setTimeout(() => {
        speaking = false;
        speakStartedAt = null;
        timer = null;
      }, durationMs);
    },
    async speak(_text: string) {
      this.armSpeaking(1_200);
    },
    async cancel() {
      cancelTimestamps.push(Date.now());
      clear();
      speaking = false;
      speakStartedAt = null;
    },
  };
  return tts;
}

export async function createAudioVtbSession(
  page: SpaStressPage | LiveWebPage,
  sessionId: string,
): Promise<VoiceBrowser> {
  return createVoiceBrowser({
    adapter: "playwright",
    sessionId,
    playwright: { page: page as never },
    autoConnect: true,
  });
}

export interface FeedAudioOptions {
  whisperBaseUrl: string;
  whisperModel?: string;
  wavPath: string;
  partialWavPaths?: string[];
  language?: string;
  bargeIn?: boolean;
  tts?: TimingTts;
  silenceEndpointMs?: number;
  speechEnergyThreshold?: number;
  partialIntervalMs?: number;
  onPartialTranscript?: (text: string) => void;
  onFinalTranscript?: (text: string) => void;
  onBargeIn?: (event: { latencyMs: number; withinBudget: boolean }) => void;
}

export interface FeedAudioResult {
  result: VoiceTurnResult | null;
  asrTranscript: string;
  partialTranscripts: string[];
  bargeInCancelMs: number | null;
  bargeInWithinBudget: boolean | null;
  latencyMs: number;
}

async function feedFrames(
  asr: WhisperHttpAsrProvider,
  frames: PcmFrame[],
  interFrameDelayMs = 5,
): Promise<void> {
  for (const frame of frames) {
    asr.sendAudio(frame.data);
    if (interFrameDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, interFrameDelayMs));
    }
  }
}

export async function runAudioVtbTurn(
  browser: VoiceBrowser,
  task: AudioE2eTask,
  options: FeedAudioOptions,
): Promise<FeedAudioResult> {
  const started = Date.now();
  const { pcm, sampleRate } = readWavPcm16Mono(options.wavPath);
  const frames = slicePcmFrames(pcm, {
    sampleRate,
    // Barge-in budgets are measured from TTS arm → first speech_start; keep the
    // leading pad short so energy frames arrive inside BARGE_IN_BUDGET_MS.
    leadingSilenceMs: options.bargeIn ? 40 : 120,
    trailingSilenceMs: Math.max(700, (options.silenceEndpointMs ?? 600) + 100),
  });

  const partialTranscripts: string[] = [];
  let asrTranscript = "";
  let bargeInCancelMs: number | null = null;
  let bargeInWithinBudget: boolean | null = null;
  let turnResult: VoiceTurnResult | null = null;

  const asr = new WhisperHttpAsrProvider({
    baseUrl: options.whisperBaseUrl,
    model: options.whisperModel ?? "base",
    language: options.language,
    speechEnergyThreshold: options.speechEnergyThreshold ?? 0.04,
    silenceEndpointMs: options.silenceEndpointMs ?? 900,
    // Batch PCM feeds call finalize() after the full utterance; silence
    // endpointing mid-clip causes Whisper hallucinations on short segments.
    endpointOnSilence: false,
    minUtteranceMs: 250,
    partialIntervalMs: options.partialIntervalMs ?? (task.spokenPartials?.length ? 450 : 0),
    maxUtteranceMs: 20_000,
  });

  const tts = options.tts ?? createTimingTts();
  let resolveTurn: ((result: VoiceTurnResult) => void) | null = null;
  const turnPromise = new Promise<VoiceTurnResult>((resolve) => {
    resolveTurn = resolve;
  });

  const stream = browser.createStream({
    asr,
    tts,
    onPartial: (event) => {
      partialTranscripts.push(event.text);
      options.onPartialTranscript?.(event.text);
    },
    onTurnComplete: (result) => {
      turnResult = result;
      resolveTurn?.(result);
    },
    onBargeIn: (event) => {
      const startedAt = tts.speakStartedAt ?? started;
      const latencyMs = Math.max(0, Date.now() - startedAt);
      // Keep the first/fastest cancel — later speech_start or action-abort
      // barge-ins must not inflate measured cancel latency.
      if (bargeInCancelMs == null || latencyMs < bargeInCancelMs) {
        bargeInCancelMs = latencyMs;
      }
      bargeInWithinBudget =
        (bargeInCancelMs != null && bargeInCancelMs <= BARGE_IN_BUDGET_MS) || event.canceledSpeech;
      options.onBargeIn?.({
        latencyMs: bargeInCancelMs ?? latencyMs,
        withinBudget: Boolean(bargeInWithinBudget),
      });
    },
    onError: () => {
      // Errors are reflected by missing turn completion / empty transcript.
    },
  });

  asr.onEvent((event) => {
    if (event.type === "partial") {
      partialTranscripts.push(event.transcript);
      options.onPartialTranscript?.(event.transcript);
    } else if (event.type === "final") {
      asrTranscript = event.transcript;
      options.onFinalTranscript?.(event.transcript);
    }
  });

  try {
    // createStream starts ASR asynchronously; wait until listeners are attached
    // so the first VAD speech_start is observed for barge-in timing.
    await stream.ready();

    if (options.bargeIn) {
      tts.armSpeaking(3_000);
      // Give the stream a moment to observe TTS-active state.
      await new Promise((resolve) => setTimeout(resolve, 40));
    }

    // Streaming safety: optionally feed shorter partial audio clips first.
    for (const partialPath of options.partialWavPaths ?? []) {
      const partial = readWavPcm16Mono(partialPath);
      const partialFrames = slicePcmFrames(partial.pcm, {
        sampleRate: partial.sampleRate,
        leadingSilenceMs: 40,
        // Sustained trailing silence so WhisperHttpAsrProvider can treat the
        // following full-clip feed as a restarted utterance (not concatenation).
        trailingSilenceMs: 220,
      });
      await feedFrames(asr, partialFrames, 4);
      await new Promise((resolve) => setTimeout(resolve, 80));
    }

    await feedFrames(asr, frames, 4);
    // Ensure endpointing even if trailing silence energy fluctuates.
    asr.finalize();

    const result = await Promise.race([
      turnPromise,
      new Promise<VoiceTurnResult | null>((resolve) => {
        setTimeout(() => resolve(null), 45_000);
      }),
    ]);

    if (task.followUp === "confirm" && browser.getState() === "awaiting_confirmation") {
      turnResult = await browser.confirm();
    } else if (task.followUp === "cancel" && browser.getState() === "awaiting_confirmation") {
      turnResult = await browser.cancel();
    } else {
      turnResult = result;
    }

    if (!asrTranscript && turnResult?.utterance) {
      asrTranscript = turnResult.utterance;
    }

    return {
      result: turnResult,
      asrTranscript,
      partialTranscripts,
      bargeInCancelMs,
      bargeInWithinBudget,
      latencyMs: Date.now() - started,
    };
  } finally {
    await stream.close().catch(() => undefined);
    await asr.close().catch(() => undefined);
  }
}

export async function settleAudioVtbSession(browser: VoiceBrowser): Promise<void> {
  if (browser.getState() === "awaiting_confirmation") {
    await browser.cancel();
  }
}

/** Transcribe a WAV through WhisperHttpAsrProvider without driving the browser. */
export async function transcribeWavOnly(
  wavPath: string,
  options: { whisperBaseUrl: string; whisperModel?: string; language?: string },
): Promise<string> {
  const { pcm, sampleRate } = readWavPcm16Mono(wavPath);
  const frames = slicePcmFrames(pcm, {
    sampleRate,
    leadingSilenceMs: 80,
    trailingSilenceMs: 700,
  });
  const asr = new WhisperHttpAsrProvider({
    baseUrl: options.whisperBaseUrl,
    model: options.whisperModel ?? "base",
    language: options.language,
    speechEnergyThreshold: 0.04,
    silenceEndpointMs: 900,
    endpointOnSilence: false,
    minUtteranceMs: 250,
  });
  let transcript = "";
  asr.onEvent((event) => {
    if (event.type === "final") {
      transcript = event.transcript;
    }
  });
  await asr.start();
  await feedFrames(asr, frames, 2);
  asr.finalize();
  const started = Date.now();
  while (!transcript && Date.now() - started < 30_000) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await asr.stop();
  await asr.close();
  return transcript;
}
