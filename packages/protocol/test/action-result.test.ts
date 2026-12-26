import { describe, expect, it } from "vitest";
import { parseActionResult, safeParseActionResult } from "../src/index.ts";
import { validActionResult } from "./fixtures/valid.ts";

describe("ActionResult contract", () => {
  it("accepts a successful action with latency breakdown", () => {
    const parsed = parseActionResult(validActionResult());
    expect(parsed.success).toBe(true);
    expect(parsed.latency.totalMs).toBe(44);
  });

  it("accepts an aborted action", () => {
    const payload = {
      ...validActionResult(),
      success: false,
      aborted: true,
      errorCode: "ABORTED" as const,
      errorMessage: "voice barge-in cancelled the action",
    };
    expect(parseActionResult(payload).errorCode).toBe("ABORTED");
  });

  it("rejects success with a non-NONE error code", () => {
    const payload = { ...validActionResult(), errorCode: "TIMEOUT" as const };
    expect(safeParseActionResult(payload).success).toBe(false);
  });

  it("rejects total latency smaller than the sum of parts", () => {
    const payload = validActionResult();
    payload.latency.totalMs = 10;
    expect(safeParseActionResult(payload).success).toBe(false);
  });
});
