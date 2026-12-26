import { describe, expect, it } from "vitest";
import { MockAsrProvider } from "../src/index.ts";
import { EN_CLICK_SUBMIT, MIXED_CLICK_SUBMIT, ZH_CLICK_LOGIN } from "./fixtures.ts";

describe("MockAsrProvider", () => {
  it("emits partial and final transcripts with automatic language detection", async () => {
    const provider = new MockAsrProvider();
    const partials: string[] = [];
    const finals: Array<{ transcript: string; locale: string }> = [];

    provider.onPartial((event) => {
      partials.push(event.transcript);
    });
    provider.onFinal((event) => {
      finals.push({ transcript: event.transcript, locale: event.locale });
    });

    const session = await provider.startSession({ sessionId: "sess_asr" });
    provider.emitPartial("click the");
    provider.emitFinal(EN_CLICK_SUBMIT);
    provider.emitFinal(ZH_CLICK_LOGIN);
    provider.emitFinal(MIXED_CLICK_SUBMIT);

    expect(partials).toEqual(["click the"]);
    expect(finals).toEqual([
      { transcript: EN_CLICK_SUBMIT, locale: "en" },
      { transcript: ZH_CLICK_LOGIN, locale: "zh" },
      { transcript: MIXED_CLICK_SUBMIT, locale: "mixed" },
    ]);

    await session.close();
    await provider.close();
  });

  it("honors an explicit locale override from the provider event", async () => {
    const provider = new MockAsrProvider();
    const locales: string[] = [];
    provider.onFinal((event) => {
      locales.push(event.locale);
    });

    await provider.startSession({ sessionId: "sess_override" });
    provider.emitFinal({
      transcript: EN_CLICK_SUBMIT,
      locale: "zh",
      detectedLanguages: ["zh"],
      codeSwitching: false,
    });

    expect(locales).toEqual(["zh"]);
    await provider.close();
  });

  it("rejects work after the provider is closed", async () => {
    const provider = new MockAsrProvider();
    await provider.startSession({ sessionId: "sess_closed" });
    await provider.close();

    expect(() => provider.emitPartial("late")).toThrow(/closed/i);
    await expect(provider.startSession({ sessionId: "sess_again" })).rejects.toThrow(/closed/i);
  });

  it("stops delivering events after a session is closed", async () => {
    const provider = new MockAsrProvider();
    const finals: string[] = [];
    provider.onFinal((event) => {
      finals.push(event.transcript);
    });

    const session = await provider.startSession({ sessionId: "sess_session_close" });
    await session.close();
    provider.emitFinal(EN_CLICK_SUBMIT);

    expect(finals).toEqual([]);
    await provider.close();
  });
});
