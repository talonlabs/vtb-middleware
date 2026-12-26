import { describe, expect, it } from "vitest";
import {
  EN_CLICK_CHECKOUT,
  EN_CLICK_SEARCH,
  EN_TYPE_QUERY,
  MIXED_CLICK_SEARCH,
  ZH_CLICK_SEARCH,
} from "../../examples/e2e-runner/app/labels.ts";
import { createE2eSession } from "../../examples/e2e-runner/index.ts";
import { ADAPTERS } from "./helpers.ts";

describe.each(ADAPTERS)("runnable demo via %s", (adapter) => {
  it("runs the documented bilingual search and checkout demo path", async () => {
    const session = await createE2eSession({
      adapter,
      driver: "mock",
      sessionId: `demo_${adapter}`,
    });
    try {
      expect((await session.speak(EN_TYPE_QUERY)).state).toBe("completed");
      expect((await session.speak(EN_CLICK_SEARCH)).state).toBe("completed");
      expect((await session.speak(ZH_CLICK_SEARCH)).state).toBe("completed");
      expect((await session.speak(MIXED_CLICK_SEARCH)).state).toBe("completed");
      const checkout = await session.speak(EN_CLICK_CHECKOUT);
      expect(checkout.state).toBe("awaiting_confirmation");
      expect(checkout.confirmationRequired).toBe(true);
    } finally {
      await session.close();
    }
  });
});
