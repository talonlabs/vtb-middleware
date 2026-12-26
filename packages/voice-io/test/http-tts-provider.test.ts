import { describe, expect, it } from "vitest";
import { HttpTtsProvider, type FetchLike, type TtsAudioMeta } from "../src/index.ts";

function audioBuffer(bytes: number[]): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

describe("HttpTtsProvider", () => {
  it("synthesizes speech through an OpenAI-compatible endpoint and invokes onAudio", async () => {
    const requests: Array<{ url: string; body: string; authorization?: string }> = [];
    const received: Array<{ byteLength: number; meta: TtsAudioMeta }> = [];
    const fetchImpl: FetchLike = async (url, init) => {
      requests.push({
        url,
        body: String(init?.body ?? ""),
        authorization: init?.headers?.Authorization,
      });
      return {
        ok: true,
        status: 200,
        headers: { get: (name) => (name === "content-type" ? "audio/mpeg" : null) },
        arrayBuffer: async () => audioBuffer([1, 2, 3, 4]),
      };
    };

    const provider = new HttpTtsProvider({
      apiKey: "tts-key",
      baseUrl: "https://tts.example.test",
      model: "tts-1",
      voice: "alloy",
      format: "mp3",
      speed: 1.1,
      fetchImpl,
      onAudio: (audio, meta) => {
        received.push({ byteLength: audio.byteLength, meta });
      },
    });

    expect(provider.speaking).toBe(false);
    const pending = provider.speak("Clicked Submit");
    expect(provider.isSpeaking()).toBe(true);
    await pending;

    expect(provider.speaking).toBe(false);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://tts.example.test/v1/audio/speech");
    expect(requests[0]?.authorization).toBe("Bearer tts-key");
    expect(requests[0]?.body).toContain("\"input\":\"Clicked Submit\"");
    expect(requests[0]?.body).toContain("\"voice\":\"alloy\"");
    expect(received).toHaveLength(1);
    expect(received[0]?.byteLength).toBe(4);
    expect(received[0]?.meta.contentType).toBe("audio/mpeg");
    expect(received[0]?.meta.text).toBe("Clicked Submit");
  });

  it("aborts an in-flight request on cancel and invokes onCancel", async () => {
    let abortSignal: AbortSignal | undefined;
    let cancelHooks = 0;
    const fetchImpl: FetchLike = (_url, init) => {
      abortSignal = init?.signal;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    };

    const provider = new HttpTtsProvider({
      fetchImpl,
      onCancel: () => {
        cancelHooks += 1;
      },
    });

    const pending = provider.speak("Please confirm Delete");
    expect(provider.speaking).toBe(true);
    await provider.cancel();
    await expect(pending).resolves.toBeUndefined();

    expect(abortSignal?.aborted).toBe(true);
    expect(cancelHooks).toBe(1);
    expect(provider.speaking).toBe(false);
    expect(provider.isSpeaking()).toBe(false);
  });

  it("throws and reports HTTP synthesis failures", async () => {
    const errors: string[] = [];
    const provider = new HttpTtsProvider({
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        headers: { get: () => null },
        arrayBuffer: async () => audioBuffer([]),
      }),
      onError: (error) => {
        errors.push(error.message);
      },
    });

    await expect(provider.speak("Clicked Submit")).rejects.toThrow(/status 503/);
    expect(errors[0]).toMatch(/status 503/);
    expect(provider.speaking).toBe(false);
  });
});
