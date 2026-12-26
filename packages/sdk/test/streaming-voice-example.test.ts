import { describe, expect, it } from "vitest";
import { runStreamingVoiceExample } from "../../../examples/streaming-voice/index.ts";

describe("examples/streaming-voice", () => {
  it("runs the offline mock provider path", async () => {
    const result = await runStreamingVoiceExample();
    expect(result.mode).toBe("mock");
    expect(result.partials).toEqual(["click", "click Submit"]);
    expect(result.turnState).toBe("completed");
    expect(result.spoken.length).toBeGreaterThan(0);
  });
});
