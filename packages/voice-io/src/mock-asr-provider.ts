import { completeLanguageDetection, normalizeTranscript } from "./language.js";
import type {
  AsrAudioChunk,
  AsrTranscriptEvent,
  AsrTranscriptInput,
  StreamingAsrProvider,
  StreamingAsrSession,
} from "./types.js";

type Listener<T> = (value: T) => void;

export class MockAsrProvider implements StreamingAsrProvider {
  readonly id: string;
  private closed = false;
  private session: MockAsrSession | null = null;
  private readonly partialListeners = new Set<Listener<AsrTranscriptEvent>>();
  private readonly finalListeners = new Set<Listener<AsrTranscriptEvent>>();
  private readonly errorListeners = new Set<Listener<Error>>();

  constructor(options: { id?: string } = {}) {
    this.id = options.id ?? "mock-asr";
  }

  async startSession(options: {
    sessionId: string;
    signal?: AbortSignal;
  }): Promise<StreamingAsrSession> {
    this.assertOpen();
    if (this.session && !this.session.closed) {
      await this.session.close();
    }
    this.session = new MockAsrSession(options.sessionId, this);
    if (options.signal) {
      if (options.signal.aborted) {
        await this.session.close();
      } else {
        options.signal.addEventListener(
          "abort",
          () => {
            void this.session?.close();
          },
          { once: true },
        );
      }
    }
    return this.session;
  }

  onPartial(listener: Listener<AsrTranscriptEvent>): () => void {
    this.partialListeners.add(listener);
    return () => {
      this.partialListeners.delete(listener);
    };
  }

  onFinal(listener: Listener<AsrTranscriptEvent>): () => void {
    this.finalListeners.add(listener);
    return () => {
      this.finalListeners.delete(listener);
    };
  }

  onError(listener: Listener<Error>): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  emitPartial(input: string | AsrTranscriptInput): void {
    this.assertOpen();
    if (!this.session || this.session.closed) {
      return;
    }
    const event = this.toEvent(input);
    this.session.buffer = event.transcript;
    for (const listener of this.partialListeners) {
      listener(event);
    }
  }

  emitFinal(input: string | AsrTranscriptInput): void {
    this.assertOpen();
    if (!this.session || this.session.closed) {
      return;
    }
    const event = this.toEvent(input);
    this.session.buffer = "";
    for (const listener of this.finalListeners) {
      listener(event);
    }
  }

  emitError(error: Error): void {
    this.assertOpen();
    for (const listener of this.errorListeners) {
      listener(error);
    }
  }

  async close(): Promise<void> {
    if (this.session && !this.session.closed) {
      await this.session.close();
    }
    this.closed = true;
    this.partialListeners.clear();
    this.finalListeners.clear();
    this.errorListeners.clear();
  }

  private toEvent(input: string | AsrTranscriptInput): AsrTranscriptEvent {
    const payload = typeof input === "string" ? { transcript: input } : input;
    const transcript = payload.transcript;
    const language = completeLanguageDetection(transcript, {
      locale: payload.locale,
      detectedLanguages: payload.detectedLanguages,
      codeSwitching: payload.codeSwitching,
    });
    return {
      transcript,
      normalized: payload.normalized ?? normalizeTranscript(transcript),
      locale: language.locale,
      detectedLanguages: language.detectedLanguages,
      codeSwitching: language.codeSwitching,
      confidence: payload.confidence,
      timestamp: payload.timestamp ?? new Date().toISOString(),
    };
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("MockAsrProvider is closed");
    }
  }
}

class MockAsrSession implements StreamingAsrSession {
  readonly sessionId: string;
  closed = false;
  buffer = "";
  private readonly provider: MockAsrProvider;

  constructor(sessionId: string, provider: MockAsrProvider) {
    this.sessionId = sessionId;
    this.provider = provider;
  }

  pushAudio(chunk: AsrAudioChunk): void {
    if (this.closed) {
      return;
    }
    if (typeof chunk.data === "string" && chunk.data.length > 0) {
      this.buffer = `${this.buffer}${chunk.data}`;
      this.provider.emitPartial(this.buffer);
    }
  }

  endUtterance(): void {
    if (this.closed) {
      return;
    }
    if (this.buffer.length > 0) {
      this.provider.emitFinal(this.buffer);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.buffer = "";
  }
}
