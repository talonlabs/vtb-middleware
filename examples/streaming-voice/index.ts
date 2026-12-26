import { createVoiceBrowser } from "@talonlabs/sdk";
import {
  DeepgramAsrProvider,
  HttpTtsProvider,
  completeLanguageDetection,
  normalizeTranscript,
  type AsrEvent,
  type AsrProvider,
  type TtsProvider,
  type TtsSpeakMeta,
} from "@talonlabs/voice-io";

class MemoryAsrProvider implements AsrProvider {
  readonly id = "memory-asr";
  started = false;
  private readonly eventListeners = new Set<(event: AsrEvent) => void>();
  private readonly errorListeners = new Set<(error: Error) => void>();

  async start(): Promise<void> {
    this.started = true;
  }

  async stop(): Promise<void> {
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

  emit(type: AsrEvent["type"], transcript: string): void {
    if (!this.started) {
      return;
    }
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

class MemoryTtsProvider implements TtsProvider {
  readonly id = "memory-tts";
  speaking = false;
  readonly spoken: string[] = [];

  isSpeaking(): boolean {
    return this.speaking;
  }

  async speak(text: string, _meta?: TtsSpeakMeta): Promise<void> {
    this.speaking = true;
    this.spoken.push(text);
    this.speaking = false;
  }

  cancel(): void {
    this.speaking = false;
  }
}

export interface StreamingVoiceResult {
  mode: "live" | "mock";
  partials: string[];
  turnState: string;
  spoken: string[];
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await wait(10);
  }
  throw new Error("Timed out waiting for the streaming voice example.");
}

export async function runStreamingVoiceExample(): Promise<StreamingVoiceResult> {
  const deepgramKey = process.env.DEEPGRAM_API_KEY;
  const ttsKey = process.env.OPENAI_API_KEY ?? process.env.TTS_API_KEY;
  const live = Boolean(deepgramKey && ttsKey);
  const memoryAsr = live ? null : new MemoryAsrProvider();
  const memoryTts = live ? null : new MemoryTtsProvider();
  const spoken: string[] = [];

  const asr: AsrProvider = live
    ? new DeepgramAsrProvider({
        apiKey: deepgramKey,
        language: "multi",
        interimResults: true,
      })
    : memoryAsr!;
  const tts: TtsProvider = live
    ? new HttpTtsProvider({
        apiKey: ttsKey,
        onAudio: (_audio, meta) => {
          spoken.push(meta.text);
        },
      })
    : memoryTts!;

  const browser = await createVoiceBrowser({ sessionId: "sess_streaming_voice_example" });
  const partials: string[] = [];
  const stream = browser.createStream({
    asr,
    tts,
    onPartial: (event) => {
      partials.push(event.text);
    },
  });

  try {
    if (!live && memoryAsr) {
      await waitFor(() => memoryAsr.started);
      memoryAsr.emit("partial", "click");
      memoryAsr.emit("partial", "click Submit");
      memoryAsr.emit("final", "click Submit");
      await waitFor(() => (memoryTts?.spoken.length ?? 0) > 0);
      spoken.push(...(memoryTts?.spoken ?? []));
    } else {
      await wait(250);
    }

    return {
      mode: live ? "live" : "mock",
      partials,
      turnState: browser.getSessionState().turnCount > 0 ? "completed" : "idle",
      spoken,
    };
  } finally {
    await stream.close();
    await browser.close();
  }
}

async function main(): Promise<void> {
  const result = await runStreamingVoiceExample();
  if (result.mode === "mock") {
    console.log("No Deepgram/TTS API key was set. Running the offline mock provider path.");
  } else {
    console.log("Using DeepgramAsrProvider and HttpTtsProvider. Speak into the configured audio source.");
  }
  console.log(JSON.stringify(result, null, 2));
}

const isDirectRun = process.argv[1]?.includes("examples/streaming-voice");
if (isDirectRun) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
