import type { Locale } from "@talonlabs/protocol";
import type { SpeechOutputQueue, SpeechPrompt } from "./types.js";

export interface InMemorySpeechOutputQueueOptions {
  autoAdvance?: boolean;
}

export class InMemorySpeechOutputQueue implements SpeechOutputQueue {
  private readonly autoAdvance: boolean;
  private readonly queue: SpeechPrompt[] = [];
  private current: SpeechPrompt | null = null;
  private readonly speakListeners = new Set<(prompt: SpeechPrompt) => void>();
  private promptSeq = 0;
  readonly cancelledIds: string[] = [];

  constructor(options: InMemorySpeechOutputQueueOptions = {}) {
    this.autoAdvance = options.autoAdvance ?? true;
  }

  get pending(): readonly SpeechPrompt[] {
    return this.queue;
  }

  get speaking(): SpeechPrompt | null {
    return this.current;
  }

  enqueue(prompt: SpeechPrompt | string): void {
    const next = typeof prompt === "string" ? this.fromText(prompt) : prompt;
    if (this.current === null) {
      this.start(next);
      return;
    }
    this.queue.push(next);
  }

  completeCurrent(): void {
    this.current = null;
    const next = this.queue.shift();
    if (next) {
      this.start(next);
    }
  }

  flush(): void {
    if (this.current) {
      this.cancelledIds.push(this.current.id);
      this.current = null;
    }
    while (this.queue.length > 0) {
      const pending = this.queue.shift();
      if (pending) {
        this.cancelledIds.push(pending.id);
      }
    }
  }

  onSpeak(listener: (prompt: SpeechPrompt) => void): () => void {
    this.speakListeners.add(listener);
    return () => {
      this.speakListeners.delete(listener);
    };
  }

  private start(prompt: SpeechPrompt): void {
    this.current = prompt;
    for (const listener of this.speakListeners) {
      listener(prompt);
    }
    if (this.autoAdvance) {
      this.completeCurrent();
    }
  }

  private fromText(text: string, locale: Locale = "en"): SpeechPrompt {
    this.promptSeq += 1;
    return {
      id: `prompt_${this.promptSeq}`,
      text,
      locale,
    };
  }
}
