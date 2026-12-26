import { describe, expect, it } from "vitest";
import { FeedbackGenerator } from "../src/index.ts";
import {
  ZH_CONFIRM_HINT,
  ZH_DONE_PREFIX,
  ZH_RETRY_HINT,
  actionResult,
  confirmEnvelope,
  duplicateNameEnvelope,
  executeEnvelope,
  rejectEnvelope,
} from "./fixtures.ts";

describe("FeedbackGenerator", () => {
  const generator = new FeedbackGenerator();

  it("confirms a successful English execute action", () => {
    const feedback = generator.generate({
      locale: "en",
      envelope: executeEnvelope(),
      result: actionResult({ success: true, errorCode: "NONE" }),
      action: "click",
      targetLabel: "Submit",
    });

    expect(feedback.locale).toBe("en");
    expect(feedback.severity).toBe("success");
    expect(feedback.spoken.toLowerCase()).toContain("submit");
    expect(feedback.ui.body.toLowerCase()).toContain("submit");
    expect(feedback.recoverySuggestion).toBeNull();
  });

  it("confirms a successful Chinese execute action in Chinese", () => {
    const feedback = generator.generate({
      locale: "zh",
      envelope: executeEnvelope(),
      result: actionResult({ success: true, errorCode: "NONE" }),
      action: "click",
      targetLabel: "Submit",
    });

    expect(feedback.locale).toBe("zh");
    expect(feedback.spoken).toContain(ZH_DONE_PREFIX);
    expect(feedback.spoken).toContain("Submit");
  });

  it("asks for high-risk confirmation of the selected target only", () => {
    const feedback = generator.generate({
      locale: "en",
      envelope: confirmEnvelope(),
      action: "click",
    });

    expect(feedback.severity).toBe("confirm");
    expect(feedback.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
    expect(feedback.candidates.map((item) => item.label)).toEqual(["Submit"]);
    expect(feedback.spoken.toLowerCase()).toContain("high-risk");
    expect(feedback.spoken).toContain("Submit");
    expect(feedback.spoken).not.toContain("Submit Order");
    expect(feedback.spoken.toLowerCase()).not.toContain("two possible matches");
    expect(feedback.spoken.toLowerCase()).toMatch(/confirm|yes/);
    expect(feedback.spoken).not.toContain("Save");
  });

  it("asks for Chinese high-risk confirmation without mixing English prompt fragments", () => {
    const feedback = generator.generate({
      locale: "zh",
      envelope: confirmEnvelope(),
      action: "click",
    });

    expect(feedback.locale).toBe("zh");
    expect(feedback.severity).toBe("confirm");
    expect(feedback.candidates.map((item) => item.label)).toEqual(["Submit"]);
    expect(feedback.spoken).toContain("Submit");
    expect(feedback.spoken).not.toContain("Submit Order");
    expect(feedback.spoken).toContain(ZH_CONFIRM_HINT);
    expect(feedback.spoken.toLowerCase()).not.toContain("yes");
    expect(feedback.spoken.toLowerCase()).not.toContain(" or ");
  });

  it("uses fully Chinese confirmation prompts for mixed-locale turns", () => {
    const feedback = generator.generate({
      locale: "mixed",
      envelope: confirmEnvelope(),
      action: "click",
    });

    expect(feedback.locale).toBe("mixed");
    expect(feedback.candidates.map((item) => item.label)).toEqual(["Submit"]);
    expect(feedback.spoken).toContain("Submit");
    expect(feedback.spoken).not.toContain("Submit Order");
    expect(feedback.spoken).toContain(ZH_CONFIRM_HINT);
    expect(feedback.spoken.toLowerCase()).not.toContain("yes");
    expect(feedback.spoken.toLowerCase()).not.toContain(" or ");
  });

  it("lists close competing candidates only for non-high-risk disambiguation", () => {
    const envelope = {
      ...confirmEnvelope(),
      failClosedReason: "SAFETY_POLICY_BLOCK" as const,
    };
    const feedback = generator.generate({
      locale: "en",
      envelope,
      action: "click",
    });

    expect(feedback.candidates).toHaveLength(2);
    expect(feedback.spoken).toContain("Submit");
    expect(feedback.spoken).toContain("Submit Order");
    expect(feedback.spoken.toLowerCase()).toContain("two possible matches");
  });

  it("explains low-confidence rejection with a recovery suggestion", () => {
    const feedback = generator.generate({
      locale: "en",
      envelope: rejectEnvelope("LOW_CONFIDENCE"),
    });

    expect(feedback.severity).toBe("error");
    expect(feedback.failClosedReason).toBe("LOW_CONFIDENCE");
    expect(feedback.spoken.toLowerCase()).toMatch(/confident|sure/);
    expect(feedback.recoverySuggestion).toBeTruthy();
    expect(feedback.recoverySuggestion?.toLowerCase()).toMatch(/repeat|specific|again/);
  });

  it("explains duplicate accessible names and asks the user to disambiguate", () => {
    const feedback = generator.generate({
      locale: "en",
      envelope: duplicateNameEnvelope(),
    });

    expect(feedback.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
    expect(feedback.spoken.toLowerCase()).toMatch(/same name|duplicate|several|more than one/);
    expect(feedback.recoverySuggestion?.toLowerCase()).toMatch(/which|left|right|specific/);
  });

  it("explains a missing element in Chinese with a recovery suggestion", () => {
    const feedback = generator.generate({
      locale: "zh",
      envelope: rejectEnvelope("NO_CANDIDATE"),
      result: actionResult({
        success: false,
        errorCode: "ELEMENT_NOT_FOUND",
        errorMessage: "missing",
      }),
    });

    expect(feedback.locale).toBe("zh");
    expect(feedback.severity).toBe("error");
    expect(feedback.recoverySuggestion).toContain(ZH_RETRY_HINT);
  });

  it("explains timeout and aborted barge-in failures", () => {
    const timeout = generator.generate({
      locale: "en",
      result: actionResult({
        success: false,
        errorCode: "TIMEOUT",
        errorMessage: "timed out",
      }),
    });
    expect(timeout.errorCode).toBe("TIMEOUT");
    expect(timeout.spoken.toLowerCase()).toContain("timed out");
    expect(timeout.recoverySuggestion?.toLowerCase()).toMatch(/try again|retry/);

    const aborted = generator.generate({
      locale: "en",
      result: actionResult({
        success: false,
        errorCode: "ABORTED",
        errorMessage: "voice barge-in cancelled the action",
      }),
    });
    expect(aborted.errorCode).toBe("ABORTED");
    expect(aborted.spoken.toLowerCase()).toMatch(/cancel/);
    expect(aborted.recoverySuggestion).toBeTruthy();
  });

  it("fails closed when neither envelope nor result is provided", () => {
    const feedback = generator.generate({ locale: "en" });
    expect(feedback.severity).toBe("error");
    expect(feedback.spoken.toLowerCase()).toMatch(/could not|unable|failed/);
    expect(feedback.recoverySuggestion).toBeTruthy();
  });
});
