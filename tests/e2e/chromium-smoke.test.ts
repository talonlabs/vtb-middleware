import { describe, expect, it } from "vitest";
import { EN_CLICK_SEARCH, EN_TYPE_QUERY } from "../../examples/e2e-runner/app/labels.ts";
import { detectChromium } from "../../examples/e2e-runner/index.ts";
import { ADAPTERS, withSession } from "./helpers.ts";

const availability = await detectChromium();

describe("real headless Chromium smoke", () => {
  it("records whether Playwright Chromium is available", () => {
    expect(typeof availability.chromiumBinary).toBe("boolean");
    if (!availability.chromiumBinary) {
      console.warn(`Skipping real Chromium assertions: ${availability.reason}`);
    }
  });

  describe.skipIf(!availability.chromiumBinary).each(ADAPTERS)("chromium %s", (adapter) => {
    it(
      "runs a live search flow against the local HTTP app",
      async () => {
        await withSession(
          adapter,
          async (session) => {
            expect(session.driver).toBe("chromium");
            const typed = await session.speak(EN_TYPE_QUERY);
            expect(typed.state).toBe("completed");
            const searched = await session.speak(EN_CLICK_SEARCH);
            expect(searched.state).toBe("completed");
            expect(await session.readStatus()).toBe("searched:laptops");
          },
          { driver: "chromium" },
        );
      },
      30_000,
    );
  });
});
