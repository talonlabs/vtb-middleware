import { describe, expect, it } from "vitest";
import { InMemorySpeechOutputQueue } from "../src/index.ts";

describe("SpeechOutputQueue", () => {
  it("plays queued prompts in order", () => {
    const queue = new InMemorySpeechOutputQueue();
    const spoken: string[] = [];
    queue.onSpeak((prompt) => {
      spoken.push(prompt.text);
    });

    queue.enqueue({ id: "p1", text: "Done. Clicked Submit.", locale: "en" });
    queue.enqueue({ id: "p2", text: "Say yes to confirm.", locale: "en" });

    expect(spoken).toEqual(["Done. Clicked Submit.", "Say yes to confirm."]);
    expect(queue.pending).toHaveLength(0);
  });

  it("flushes pending speech immediately on barge-in", () => {
    const queue = new InMemorySpeechOutputQueue({ autoAdvance: false });
    queue.enqueue({ id: "p1", text: "Did you mean Submit or Submit Order?", locale: "en" });
    queue.enqueue({ id: "p2", text: "Please confirm.", locale: "en" });

    expect(queue.speaking?.id).toBe("p1");
    expect(queue.pending.map((prompt) => prompt.id)).toEqual(["p2"]);

    queue.flush();

    expect(queue.speaking).toBeNull();
    expect(queue.pending).toHaveLength(0);
    expect(queue.cancelledIds).toEqual(["p1", "p2"]);
  });

  it("does not speak prompts enqueued after a flush until new speech is queued", () => {
    const queue = new InMemorySpeechOutputQueue({ autoAdvance: false });
    const spoken: string[] = [];
    queue.onSpeak((prompt) => {
      spoken.push(prompt.text);
    });

    queue.enqueue({ id: "p1", text: "Working.", locale: "en" });
    queue.flush();
    expect(spoken).toEqual(["Working."]);

    queue.enqueue({ id: "p2", text: "Cancelled. What should I do next?", locale: "en" });
    expect(spoken).toEqual(["Working.", "Cancelled. What should I do next?"]);
  });
});
