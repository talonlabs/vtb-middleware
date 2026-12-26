import { describe, expect, it } from "vitest";
import {
  DeepgramAsrProvider,
  type AsrEvent,
  type DeepgramSocketEvent,
  type DeepgramWebSocketLike,
} from "../src/index.ts";
import { EN_CLICK_SUBMIT, ZH_CLICK_LOGIN } from "./fixtures.ts";

class FakeDeepgramSocket implements DeepgramWebSocketLike {
  readyState = 0;
  readonly sent: Array<string | ArrayBufferLike | ArrayBufferView> = [];
  readonly url: string;
  readonly protocols: string[] | undefined;
  private readonly listeners = new Map<string, Set<(event: DeepgramSocketEvent) => void>>();

  constructor(url: string, protocols?: string[]) {
    this.url = url;
    this.protocols = protocols;
  }

  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: DeepgramSocketEvent) => void,
  ): void {
    const bucket = this.listeners.get(type) ?? new Set();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: DeepgramSocketEvent) => void,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string | ArrayBufferLike | ArrayBufferView): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.emit("close", { code: 1000, reason: "closed" });
  }

  open(): void {
    this.readyState = 1;
    this.emit("open", {});
  }

  emitMessage(payload: unknown): void {
    this.emit("message", { data: typeof payload === "string" ? payload : JSON.stringify(payload) });
  }

  emitError(message = "socket failed"): void {
    this.emit("error", { message });
  }

  private emit(type: string, event: DeepgramSocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

function resultsFrame(options: {
  transcript: string;
  confidence?: number;
  isFinal?: boolean;
  speechFinal?: boolean;
}): Record<string, unknown> {
  return {
    type: "Results",
    is_final: options.isFinal ?? false,
    speech_final: options.speechFinal ?? false,
    channel: {
      alternatives: [
        {
          transcript: options.transcript,
          confidence: options.confidence ?? 0.91,
        },
      ],
    },
  };
}

async function startProvider(options: ConstructorParameters<typeof DeepgramAsrProvider>[0] = {}) {
  let socket: FakeDeepgramSocket | undefined;
  const provider = new DeepgramAsrProvider({
    apiKey: "test-key",
    language: "multi",
    ...options,
    webSocketFactory: (url, protocols) => {
      socket = new FakeDeepgramSocket(url, protocols);
      queueMicrotask(() => socket?.open());
      return socket;
    },
  });
  const events: AsrEvent[] = [];
  const errors: Error[] = [];
  provider.onEvent((event) => {
    events.push(event);
  });
  provider.onError((error) => {
    errors.push(error);
  });
  await provider.start();
  if (!socket) {
    throw new Error("Fake Deepgram socket was not created.");
  }
  return { provider, socket, events, errors };
}

describe("DeepgramAsrProvider", () => {
  it("connects with configurable query params and emits interim, is_final, then speech_final", async () => {
    const { provider, socket, events } = await startProvider({
      model: "nova-2",
      encoding: "linear16",
      sampleRate: 16_000,
      interimResults: true,
      endpointing: 250,
    });

    expect(socket.url).toContain("model=nova-2");
    expect(socket.url).toContain("language=multi");
    expect(socket.url).toContain("encoding=linear16");
    expect(socket.url).toContain("sample_rate=16000");
    expect(socket.url).toContain("interim_results=true");
    expect(socket.url).toContain("endpointing=250");
    expect(socket.protocols).toEqual(["token", "test-key"]);

    socket.emitMessage(resultsFrame({ transcript: "click", isFinal: false }));
    socket.emitMessage(resultsFrame({ transcript: "click Submit", isFinal: true, speechFinal: false }));
    socket.emitMessage(resultsFrame({ transcript: "click Submit", isFinal: true, speechFinal: true }));

    expect(events.map((event) => event.type)).toEqual(["partial", "partial", "final"]);
    expect(events[0]?.transcript).toBe("click");
    expect(events[1]?.isFinal).toBe(true);
    expect(events[1]?.speechFinal).toBe(false);
    expect(events[1]?.transcript).toBe("click Submit");
    expect(events[2]?.transcript).toBe("click Submit");
    expect(events[2]?.speechFinal).toBe(true);
    expect(events[2]?.locale).toBe("en");
    expect(events[2]?.confidence).toBe(0.91);

    await provider.stop();
  });

  it("emits a final event from UtteranceEnd when speech_final never arrives", async () => {
    const { provider, socket, events } = await startProvider();
    socket.emitMessage(resultsFrame({ transcript: "click Submit", isFinal: false }));
    socket.emitMessage({ type: "UtteranceEnd", last_word_end: 1.2 });

    expect(events.map((event) => event.type)).toEqual(["partial", "final"]);
    expect(events[1]?.transcript).toBe("click Submit");
    expect(events[1]?.utteranceEnd).toBe(true);
    await provider.stop();
  });

  it("detects bilingual English and Chinese transcripts", async () => {
    const { provider, socket, events } = await startProvider({ language: "zh" });
    socket.emitMessage(resultsFrame({ transcript: EN_CLICK_SUBMIT, isFinal: true, speechFinal: true }));
    socket.emitMessage(resultsFrame({ transcript: ZH_CLICK_LOGIN, isFinal: true, speechFinal: true }));

    expect(events).toHaveLength(2);
    expect(events[0]?.locale).toBe("en");
    expect(events[1]?.locale).toBe("zh");
    expect(events[1]?.transcript).toBe(ZH_CLICK_LOGIN);
    await provider.stop();
  });

  it("forwards audio chunks and control frames on an open socket", async () => {
    const { provider, socket } = await startProvider();
    const chunk = new Uint8Array([1, 2, 3, 4]);
    provider.sendAudio(chunk);
    provider.keepAlive();
    provider.finalize();

    expect(socket.sent[0]).toBe(chunk);
    expect(socket.sent[1]).toBe(JSON.stringify({ type: "KeepAlive" }));
    expect(socket.sent[2]).toBe(JSON.stringify({ type: "Finalize" }));
    await provider.stop();
    expect(socket.sent.at(-1)).toBe(JSON.stringify({ type: "CloseStream" }));
  });

  it("reports malformed frames, socket errors, and closes without throwing", async () => {
    const { provider, socket, errors } = await startProvider();
    socket.emitMessage("{not-json");
    socket.emitMessage({ type: "Results" });
    socket.emitError("upstream reset");

    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors[0]?.message).toMatch(/JSON/i);

    await expect(provider.stop()).resolves.toBeUndefined();
    expect(() => provider.sendAudio(new Uint8Array([9]))).not.toThrow();
    socket.emitMessage(resultsFrame({ transcript: "late", isFinal: true, speechFinal: true }));
  });

  it("surfaces connection failures through start() and onError", async () => {
    let socket: FakeDeepgramSocket | undefined;
    const provider = new DeepgramAsrProvider({
      webSocketFactory: (url, protocols) => {
        socket = new FakeDeepgramSocket(url, protocols);
        queueMicrotask(() => socket?.emitError("handshake failed"));
        return socket;
      },
    });
    const errors: string[] = [];
    provider.onError((error) => {
      errors.push(error.message);
    });

    await expect(provider.start()).rejects.toThrow(/handshake failed|connection failed/i);
    expect(errors.length).toBeGreaterThan(0);
    await provider.stop();
  });
});
