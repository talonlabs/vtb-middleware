import { describe, expect, it } from "vitest";
import {
  EN_CLICK_CHECKOUT,
  EN_CLICK_DELETE,
  EN_CLICK_MISSING,
  EN_CLICK_SAVE,
  EN_CLICK_SEARCH,
  EN_TYPE_QUERY,
  MIXED_CLICK_SEARCH,
  MIXED_TYPE_QUERY,
  PII_API_KEY,
  PII_CARD,
  PII_EMAIL,
  PII_PASSWORD,
  PII_PHONE,
  PII_TOKEN,
  ZH_CLICK_DELETE,
  ZH_CLICK_SEARCH,
} from "../../examples/e2e-runner/app/labels.ts";
import { ADAPTERS, assertNoSecrets, telemetryDump, withSession } from "./helpers.ts";

describe.each(ADAPTERS)("E2E pipeline via %s", (adapter) => {
  it("executes an English search flow and speaks success feedback", async () => {
    await withSession(adapter, async (session) => {
      const typed = await session.speak(EN_TYPE_QUERY);
      expect(typed.state).toBe("completed");
      expect(typed.intent?.language.locale).toBe("en");
      const searched = await session.speak(EN_CLICK_SEARCH);
      expect(searched.state).toBe("completed");
      expect(searched.result?.success).toBe(true);
      expect(await session.readStatus()).toBe("searched:laptops");
      expect(session.plugins.feedbackSink.spoken.some((item) => item.locale === "en")).toBe(true);
      expect(session.plugins.lastExtractedNames.length).toBeGreaterThan(0);
    });
  });

  it("executes a Chinese search click with zh feedback", async () => {
    await withSession(adapter, async (session) => {
      const outcome = await session.speak(ZH_CLICK_SEARCH);
      expect(outcome.intent?.language.locale).toBe("zh");
      expect(outcome.state).toBe("completed");
      expect(await session.readStatus()).toBe("searched:");
      const spoken = session.plugins.feedbackSink.spoken.at(-1);
      expect(spoken?.locale).toBe("zh");
      expect(spoken?.spoken.length).toBeGreaterThan(0);
    });
  });

  it("executes mixed code-switched type and click turns", async () => {
    await withSession(adapter, async (session) => {
      const typed = await session.speak(MIXED_TYPE_QUERY);
      expect(typed.intent?.language.locale).toBe("mixed");
      expect(typed.intent?.language.codeSwitching).toBe(true);
      expect(typed.state).toBe("completed");
      const clicked = await session.speak(MIXED_CLICK_SEARCH);
      expect(clicked.intent?.language.locale).toBe("mixed");
      expect(clicked.state).toBe("completed");
      expect(await session.readStatus()).toBe("searched:laptops");
    });
  });

  it("requires confirmation for high-risk checkout and delete, then executes after confirm", async () => {
    await withSession(adapter, async (session) => {
      const pending = await session.speak(EN_CLICK_CHECKOUT);
      expect(pending.state).toBe("awaiting_confirmation");
      expect(pending.confirmationRequired).toBe(true);
      expect(pending.envelope?.failClosedReason).toBe("HIGH_RISK_CONFIRMATION_REQUIRED");
      expect(await session.readStatus()).toBe("idle");

      const confirmed = await session.confirm();
      expect(confirmed.state).toBe("completed");
      expect(await session.readStatus()).toBe("checked-out");

      await session.rollback();
      const deletePending = await session.speak(EN_CLICK_DELETE);
      expect(deletePending.state).toBe("awaiting_confirmation");
      const declined = await session.decline();
      expect(declined.state).toBe("canceled");
      expect(await session.readStatus()).toBe("idle");

      const zhDelete = await session.speak(ZH_CLICK_DELETE);
      expect(zhDelete.state).toBe("awaiting_confirmation");
    });
  });

  it("rejects an adversarial missing target without mutating the page", async () => {
    await withSession(adapter, async (session) => {
      const outcome = await session.speak(EN_CLICK_MISSING);
      expect(outcome.state).toBe("rejected");
      expect(outcome.result?.errorCode).toBe("REJECTED_BY_POLICY");
      expect(["LOW_CONFIDENCE", "NO_CANDIDATE"]).toContain(outcome.envelope?.failClosedReason);
      expect(await session.readStatus()).toBe("idle");
    });
  });

  it("fail-closes duplicate Save labels instead of executing", async () => {
    await withSession(adapter, async (session) => {
      const outcome = await session.speak(EN_CLICK_SAVE);
      expect(outcome.state === "rejected" || outcome.state === "awaiting_confirmation").toBe(true);
      expect(outcome.envelope?.failClosedReason).toBe("AMBIGUOUS_DUPLICATE_NAME");
      expect(await session.readStatus()).toBe("idle");
    });
  });

  it("cancels an in-flight turn on barge-in and supports retry plus rollback", async () => {
    await withSession(
      adapter,
      async (session) => {
        const interrupted = await session.bargeInDuring(EN_CLICK_SEARCH);
        expect(interrupted.state).toBe("canceled");
        expect(interrupted.result?.aborted).toBe(true);
        expect(await session.readStatus()).toBe("idle");

        const retried = await session.retryLast();
        expect(retried.state).toBe("completed");
        expect(await session.readStatus()).toBe("searched:");

        await session.rollback();
        expect(await session.readStatus()).toBe("idle");
      },
      { actionDelayMs: 250 },
    );
  });

  it("redacts passwords, cards, emails, phones, and tokens from session logs", async () => {
    await withSession(adapter, async (session) => {
      await session.speak(`type ${PII_EMAIL} into Email`);
      await session.speak(`type password=${PII_PASSWORD} into Password`);
      await session.speak(`type ${PII_PASSWORD} into Password`);
      const leaky = await session.speak(
        `password=${PII_PASSWORD} card ${PII_CARD} ${PII_TOKEN} api_key=${PII_API_KEY} email ${PII_EMAIL} phone ${PII_PHONE}`,
      );
      expect(["rejected", "completed", "errored", "awaiting_confirmation"]).toContain(leaky.state);

      const stored = session.plugins.telemetrySink.store.list(session.sessionId);
      expect(stored.length).toBeGreaterThan(0);
      assertNoSecrets(stored);
      assertNoSecrets(session.plugins.telemetrySink.rawEvents);
      expect(telemetryDump(session)).not.toContain(PII_PASSWORD);
      expect(telemetryDump(session)).not.toContain(PII_EMAIL);
      expect(telemetryDump(session)).not.toContain(PII_CARD);
      expect(telemetryDump(session)).not.toContain(PII_PHONE);
    });
  });
});
