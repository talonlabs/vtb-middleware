import { afterEach, describe, expect, it, vi } from "vitest";
import {
  WhisperHttpAsrProvider,
  buildTranscriptionsUrl,
  encodePcm16MonoWav,
  pcmFrameEnergy,
  type AsrEvent,
  type AsrTranscriptEvent,
  type WhisperFetchLike,
  type WhisperFetchLikeResponse,
} from "../src/index.ts";

afterEach(() => {
  vi.useRealTimers();
});

function sinePcm(options: {
  durationMs: number;
  sampleRate?: number;
  frequencyHz?: number;
  amplitude?: number;
}): Uint8Array {
  const sampleRate = options.sampleRate ?? 16_000;
  const frequencyHz = options.frequencyHz ?? 440;
  const amplitude = options.amplitude ?? 0.4;
  const sampleCount = Math.max(1, Math.floor((sampleRate * options.durationMs) / 1000));
  const out = new Uint8Array(sampleCount * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = Math.sin((2 * Math.PI * frequencyHz * i) / sampleRate) * amplitude;
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(sample * 32767))), true);
  }
  return out;
}

function silencePcm(durationMs: number, sampleRate = 16_000): Uint8Array {
  const sampleCount = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  return new Uint8Array(sampleCount * 2);
}

function mockFetch(
  handler: (input: string, init?: Parameters<WhisperFetchLike>[1]) => Promise<{
    text: string;
    status?: number;
    ok?: boolean;
  }>,
): {
  fetchImpl: WhisperFetchLike;
  calls: Array<{ input: string; init?: Parameters<WhisperFetchLike>[1] }>;
} {
  const calls: Array<{ input: string; init?: Parameters<WhisperFetchLike>[1] }> = [];
  const fetchImpl: WhisperFetchLike = async (input, init) => {
    calls.push({ input, init });
    const result = await handler(input, init);
    const response: WhisperFetchLikeResponse = {
      ok: result.ok ?? true,
      status: result.status ?? 200,
      headers: { get: () => "application/json" },
      text: async () => result.text,
    };
    return response;
  };
  return { fetchImpl, calls };
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 1_000,
  stepMs = 5,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, stepMs));
  }
}

describe("encodePcm16MonoWav", () => {
  it("writes a valid RIFF/WAV header for 16 kHz mono PCM", () => {
    const pcm = sinePcm({ durationMs: 100 });
    const wav = encodePcm16MonoWav(pcm, 16_000);
    expect(wav.byteLength).toBe(44 + pcm.byteLength);

    const ascii = (offset: number, length: number) =>
      String.fromCharCode(...wav.slice(offset, offset + length));
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

    expect(ascii(0, 4)).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(36 + pcm.byteLength);
    expect(ascii(8, 4)).toBe("WAVE");
    expect(ascii(12, 4)).toBe("fmt ");
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(36, 4)).toBe("data");
    expect(view.getUint32(40, true)).toBe(pcm.byteLength);
    expect(Array.from(wav.slice(44, 44 + 8))).toEqual(Array.from(pcm.slice(0, 8)));
  });
});

describe("buildTranscriptionsUrl", () => {
  it("normalizes base, /v1, and full transcriptions paths", () => {
    expect(buildTranscriptionsUrl("http://127.0.0.1:8090")).toBe(
      "http://127.0.0.1:8090/v1/audio/transcriptions",
    );
    expect(buildTranscriptionsUrl("http://127.0.0.1:8090/v1/")).toBe(
      "http://127.0.0.1:8090/v1/audio/transcriptions",
    );
    expect(buildTranscriptionsUrl("http://127.0.0.1:8090/v1/audio/transcriptions")).toBe(
      "http://127.0.0.1:8090/v1/audio/transcriptions",
    );
  });
});

describe("pcmFrameEnergy", () => {
  it("scores speech above silence", () => {
    expect(pcmFrameEnergy(silencePcm(40))).toBe(0);
    expect(pcmFrameEnergy(sinePcm({ durationMs: 40 }))).toBeGreaterThan(0.2);
  });
});

describe("WhisperHttpAsrProvider", () => {
  it("endpointing speech then silence posts WAV and emits a final transcript", async () => {
    const { fetchImpl, calls } = mockFetch(async () => ({
      text: JSON.stringify({ text: "click submit" }),
    }));
    const provider = new WhisperHttpAsrProvider({
      baseUrl: "http://whisper.test",
      apiKey: "sk-test",
      model: "base",
      language: "en",
      prompt: "browser commands",
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 40,
      fetchImpl,
    });
    const finals: AsrTranscriptEvent[] = [];
    const events: AsrEvent[] = [];
    provider.onFinal((event) => finals.push(event));
    provider.onEvent((event) => events.push(event));

    const session = await provider.startSession({ sessionId: "sess_1" });
    let ts = 1_000;
    session.pushAudio({ data: sinePcm({ durationMs: 80 }), timestampMs: ts, energy: 0.8 });
    ts += 80;
    session.pushAudio({ data: sinePcm({ durationMs: 80 }), timestampMs: ts, energy: 0.8 });
    ts += 80;
    session.pushAudio({ data: silencePcm(40), timestampMs: ts, energy: 0 });

    await waitFor(() => finals.length === 1);
    expect(finals[0]?.transcript).toBe("click submit");
    expect(finals[0]?.locale).toBe("en");
    expect(events.some((event) => event.type === "final")).toBe(true);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.input).toBe("http://whisper.test/v1/audio/transcriptions");
    const body = calls[0]?.init?.body;
    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;
    expect(form.get("model")).toBe("base");
    expect(form.get("language")).toBe("en");
    expect(form.get("prompt")).toBe("browser commands");
    expect(form.get("response_format")).toBe("json");
    const file = form.get("file");
    expect(file).toBeInstanceOf(Blob);
    const wavBytes = new Uint8Array(await (file as Blob).arrayBuffer());
    expect(String.fromCharCode(...wavBytes.slice(0, 4))).toBe("RIFF");
    expect(calls[0]?.init?.headers?.Authorization).toBe("Bearer sk-test");

    await provider.close();
  });

  it("emits rolling partials when partialIntervalMs is enabled", async () => {
    let requestCount = 0;
    const { fetchImpl } = mockFetch(async () => {
      requestCount += 1;
      return {
        text: JSON.stringify({
          text: requestCount === 1 ? "click" : "click submit",
        }),
      };
    });
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 80,
      partialIntervalMs: 30,
      fetchImpl,
    });
    const partials: AsrTranscriptEvent[] = [];
    const finals: AsrTranscriptEvent[] = [];
    provider.onPartial((event) => partials.push(event));
    provider.onFinal((event) => finals.push(event));

    const session = await provider.startSession({ sessionId: "sess_partial" });
    let ts = 2_000;
    for (let i = 0; i < 6; i += 1) {
      session.pushAudio({
        data: sinePcm({ durationMs: 40 }),
        timestampMs: ts,
        energy: 0.9,
      });
      ts += 40;
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    await waitFor(() => partials.length >= 1, 1_500);
    session.pushAudio({ data: silencePcm(40), timestampMs: ts, energy: 0 });
    await waitFor(() => finals.length === 1, 1_500);

    expect(partials[0]?.transcript.length).toBeGreaterThan(0);
    expect(finals[0]?.transcript).toContain("click");
    await provider.close();
  });

  it("skips empty and near-silent buffers without calling HTTP", async () => {
    const { fetchImpl, calls } = mockFetch(async () => ({
      text: JSON.stringify({ text: "should not appear" }),
    }));
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 20,
      fetchImpl,
    });
    const finals: AsrTranscriptEvent[] = [];
    provider.onFinal((event) => finals.push(event));

    const session = await provider.startSession({ sessionId: "sess_silent" });
    session.pushAudio({ data: silencePcm(80), timestampMs: 1, energy: 0 });
    session.endUtterance();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(calls).toHaveLength(0);
    expect(finals).toHaveLength(0);
    await provider.close();
  });

  it("surfaces HTTP errors through onError without throwing", async () => {
    const { fetchImpl } = mockFetch(async () => ({
      ok: false,
      status: 503,
      text: "upstream unavailable",
    }));
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 20,
      minUtteranceMs: 0,
      fetchImpl,
    });
    const errors: Error[] = [];
    provider.onError((error) => errors.push(error));

    await provider.start();
    provider.sendAudio(sinePcm({ durationMs: 220 }));
    provider.sendAudio(silencePcm(40));
    await waitFor(() => errors.length === 1);
    expect(errors[0]?.message).toContain("503");
    await provider.stop();
    await provider.close();
  });

  it("abort/close safely cancels in-flight transcription", async () => {
    let resolveFetch: ((value: { text: string }) => void) | null = null;
    const { fetchImpl, calls } = mockFetch(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 15,
      minUtteranceMs: 0,
      fetchImpl,
    });
    const finals: AsrTranscriptEvent[] = [];
    const errors: Error[] = [];
    provider.onFinal((event) => finals.push(event));
    provider.onError((error) => errors.push(error));

    const session = await provider.startSession({ sessionId: "sess_abort" });
    session.pushAudio({ data: sinePcm({ durationMs: 220 }), timestampMs: 10, energy: 0.9 });
    session.pushAudio({ data: silencePcm(20), timestampMs: 230, energy: 0 });
    await waitFor(() => calls.length === 1);

    await provider.close();
    resolveFetch?.({ text: JSON.stringify({ text: "late result" }) });
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(finals).toHaveLength(0);
    expect(errors).toHaveLength(0);
  });

  it("AsrProvider finalize flushes the buffered utterance", async () => {
    const { fetchImpl } = mockFetch(async () => ({
      text: JSON.stringify({ text: "open settings" }),
    }));
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 500,
      minUtteranceMs: 0,
      endpointOnSilence: false,
      fetchImpl,
    });
    const events: AsrEvent[] = [];
    provider.onEvent((event) => events.push(event));

    await provider.start();
    provider.sendAudio(sinePcm({ durationMs: 220 }));
    provider.finalize();
    await waitFor(() => events.some((event) => event.type === "final"));
    expect(events.find((event) => event.type === "final")?.transcript).toBe("open settings");
    await provider.stop();
    await provider.close();
  });

  it("encodeWav on the provider matches the standalone helper", () => {
    const provider = new WhisperHttpAsrProvider({ sampleRate: 16_000 });
    const pcm = sinePcm({ durationMs: 25 });
    expect(Array.from(provider.encodeWav(pcm))).toEqual(
      Array.from(encodePcm16MonoWav(pcm, 16_000)),
    );
  });

  it("emits speech_start on the first energetic frame before any HTTP call", async () => {
    const { fetchImpl, calls } = mockFetch(async () => ({
      text: JSON.stringify({ text: "click submit" }),
    }));
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 500,
      endpointOnSilence: false,
      minUtteranceMs: 0,
      fetchImpl,
    });
    const events: AsrEvent[] = [];
    provider.onEvent((event) => events.push(event));

    await provider.start();
    provider.sendAudio(sinePcm({ durationMs: 40 }));
    await waitFor(() => events.some((event) => event.type === "speech_start"));

    expect(calls).toHaveLength(0);
    expect(events[0]?.type).toBe("speech_start");
    expect(events[0]?.transcript).toBe("");
    expect(typeof events[0]?.energy).toBe("number");

    provider.finalize();
    await waitFor(() => events.some((event) => event.type === "final"));
    expect(calls).toHaveLength(1);
    await provider.stop();
    await provider.close();
  });

  it("setContextPrompt and updateContext refresh multipart fields on the next request", async () => {
    const { fetchImpl, calls } = mockFetch(async () => ({
      text: JSON.stringify({ text: "ok" }),
    }));
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 500,
      endpointOnSilence: false,
      minUtteranceMs: 0,
      language: "en",
      prompt: "initial",
      fetchImpl,
    });
    provider.setContextPrompt("Refresh Board, Open Invite, Query");
    provider.updateContext({ language: "zh" });

    await provider.start();
    provider.sendAudio(sinePcm({ durationMs: 220 }));
    provider.finalize();
    await waitFor(() => calls.length === 1);

    const form = calls[0]?.init?.body as FormData;
    expect(form.get("prompt")).toBe("Refresh Board, Open Invite, Query");
    expect(form.get("language")).toBe("zh");
    await provider.stop();
    await provider.close();
  });

  it("clears the PCM buffer on speech restart after sustained silence so finals are not concatenated", async () => {
    const sizes: number[] = [];
    const { fetchImpl, calls } = mockFetch(async (_input, init) => {
      const form = init?.body as FormData;
      const file = form.get("file") as Blob;
      sizes.push(file.size);
      return { text: JSON.stringify({ text: "Type Q4 launch" }) };
    });
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 500,
      endpointOnSilence: false,
      minUtteranceMs: 0,
      fetchImpl,
    });
    const events: AsrEvent[] = [];
    provider.onEvent((event) => events.push(event));

    await provider.start();
    // Short partial utterance.
    provider.sendAudio(sinePcm({ durationMs: 120 }));
    // Sustained silence gap (>= restart threshold) before the full clip.
    provider.sendAudio(silencePcm(200));
    // Full restart after silence — should replace the abandoned buffer.
    provider.sendAudio(sinePcm({ durationMs: 220 }));
    provider.finalize();
    await waitFor(() => calls.length === 1);

    const speechStarts = events.filter((event) => event.type === "speech_start");
    expect(speechStarts.length).toBeGreaterThanOrEqual(2);
    const fullOnly = encodePcm16MonoWav(sinePcm({ durationMs: 220 }), 16_000).byteLength;
    const concatenated = encodePcm16MonoWav(
      (() => {
        const a = sinePcm({ durationMs: 120 });
        const b = silencePcm(200);
        const c = sinePcm({ durationMs: 220 });
        const out = new Uint8Array(a.byteLength + b.byteLength + c.byteLength);
        out.set(a, 0);
        out.set(b, a.byteLength);
        out.set(c, a.byteLength + b.byteLength);
        return out;
      })(),
      16_000,
    ).byteLength;
    expect(sizes[0]).toBeLessThan(concatenated);
    expect(sizes[0]).toBeGreaterThanOrEqual(fullOnly - 4);
    await provider.stop();
    await provider.close();
  });

  it("does not truncate the buffer on a brief mid-utterance energy dip", async () => {
    const sizes: number[] = [];
    const { fetchImpl, calls } = mockFetch(async (_input, init) => {
      const form = init?.body as FormData;
      const file = form.get("file") as Blob;
      sizes.push(file.size);
      return { text: JSON.stringify({ text: "click Refresh Board" }) };
    });
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 500,
      endpointOnSilence: false,
      minUtteranceMs: 0,
      fetchImpl,
    });

    await provider.start();
    provider.sendAudio(sinePcm({ durationMs: 120 }));
    provider.sendAudio(silencePcm(20)); // brief dip only
    provider.sendAudio(sinePcm({ durationMs: 120 }));
    provider.finalize();
    await waitFor(() => calls.length === 1);

    const expected = encodePcm16MonoWav(
      (() => {
        const a = sinePcm({ durationMs: 120 });
        const b = silencePcm(20);
        const c = sinePcm({ durationMs: 120 });
        const out = new Uint8Array(a.byteLength + b.byteLength + c.byteLength);
        out.set(a, 0);
        out.set(b, a.byteLength);
        out.set(c, a.byteLength + b.byteLength);
        return out;
      })(),
      16_000,
    ).byteLength;
    expect(sizes[0]).toBe(expected);
    await provider.stop();
    await provider.close();
  });

  it("does not re-emit speech_start on brief mid-utterance energy dips", async () => {
    const { fetchImpl } = mockFetch(async () => ({
      text: JSON.stringify({ text: "click Refresh Board" }),
    }));
    const provider = new WhisperHttpAsrProvider({
      speechEnergyThreshold: 0.05,
      silenceEndpointMs: 500,
      endpointOnSilence: false,
      minUtteranceMs: 0,
      fetchImpl,
    });
    const events: AsrEvent[] = [];
    provider.onEvent((event) => events.push(event));

    await provider.start();
    provider.sendAudio(sinePcm({ durationMs: 120 }));
    provider.sendAudio(silencePcm(40)); // brief dip below restart threshold
    provider.sendAudio(sinePcm({ durationMs: 120 }));
    provider.finalize();
    await waitFor(() => events.some((event) => event.type === "final"));

    const speechStarts = events.filter((event) => event.type === "speech_start");
    expect(speechStarts).toHaveLength(1);
    await provider.stop();
    await provider.close();
  });
});

describe("WhisperHttpAsrProvider fallback transcription", () => {
  async function run(options: {
    language?: string;
    responses: Array<{ text: string; status?: number }>;
    accept?: boolean;
  }) {
    let index = 0;
    const { fetchImpl, calls } = mockFetch(async () => {
      const response = options.responses[Math.min(index, options.responses.length - 1)]!;
      index += 1;
      return {
        text: JSON.stringify({ text: response.text }),
        ...(response.status ? { status: response.status, ok: false } : {}),
      };
    });
    const provider = new WhisperHttpAsrProvider({
      baseUrl: "http://whisper.test",
      prompt: "primary prompt",
      endpointOnSilence: false,
      fetchImpl,
      ...(options.language ? { language: options.language } : {}),
    });
    provider.setFallbackPolicy({
      languageFor: (text, configured) =>
        configured || text === "click home" ? null : "zh",
      accept: (_original, alternative) =>
        options.accept ?? alternative.startsWith("open"),
      promptFor: () => "fallback prompt",
    });
    const finals: string[] = [];
    provider.onFinal((event) => finals.push(event.transcript));
    const session = await provider.startSession({ sessionId: "sess_fallback" });
    session.pushAudio({ data: sinePcm({ durationMs: 300 }), timestampMs: 1000, energy: 0.8 });
    session.endUtterance();
    await waitFor(() => finals.length > 0);
    await provider.close();
    const forms = calls.map((call) => call.init?.body as FormData);
    return {
      finals,
      languages: forms.map((form) => form.get("language")),
      prompts: forms.map((form) => form.get("prompt")),
    };
  }

  it("retries an unrecognized final transcript in another language", async () => {
    expect(await run({ responses: [{ text: "unclear" }, { text: "open settings" }] })).toEqual({
      finals: ["open settings"],
      languages: [null, "zh"],
      prompts: ["primary prompt", "fallback prompt"],
    });
  });

  it("keeps the original transcript when the retry is rejected or fails", async () => {
    expect((await run({ responses: [{ text: "unclear" }, { text: "still unclear" }] })).finals).toEqual([
      "unclear",
    ]);
    expect((await run({ responses: [{ text: "unclear" }, { text: "", status: 500 }] })).finals).toEqual([
      "unclear",
    ]);
  });

  it("does not retry recognized commands or override an explicit language", async () => {
    expect((await run({ responses: [{ text: "click home" }] })).languages).toEqual([null]);
    expect((await run({ language: "en", responses: [{ text: "unclear" }] })).languages).toEqual(["en"]);
  });
});
