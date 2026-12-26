import { describe, expect, it } from "vitest";
import {
  EN_CHECKOUT,
  EN_DELETE,
  EN_EMAIL,
  EN_LOGIN,
  EN_QUERY,
  EN_SAVE,
  EN_SEARCH,
  ZH_CHECKOUT,
  ZH_DELETE,
  ZH_LOGIN,
  ZH_SAVE,
  ZH_SEARCH,
} from "../../examples/e2e-runner/app/labels.ts";
import { startTestAppServer } from "../../examples/e2e-runner/app/server.ts";
import { createE2eSession } from "../../examples/e2e-runner/index.ts";

describe("local bilingual test app", () => {
  it("serves login, search, high-risk, duplicate, and bilingual controls", async () => {
    const server = await startTestAppServer();
    try {
      const response = await fetch(server.url);
      const html = await response.text();
      expect(response.ok).toBe(true);
      expect(html).toContain(EN_EMAIL);
      expect(html).toContain(EN_LOGIN);
      expect(html).toContain(EN_QUERY);
      expect(html).toContain(EN_SEARCH);
      expect(html).toContain(EN_CHECKOUT);
      expect(html).toContain(EN_DELETE);
      expect(html).toContain(EN_SAVE);
      expect(html).toContain(ZH_LOGIN);
      expect(html).toContain(ZH_SEARCH);
      expect(html).toContain(ZH_CHECKOUT);
      expect(html).toContain(ZH_DELETE);
      expect(html).toContain(ZH_SAVE);
      expect(html.split(EN_SAVE).length - 1).toBeGreaterThanOrEqual(2);
    } finally {
      await server.close();
    }
  });

  it("extracts a protocol snapshot with duplicate-name hints from the served HTML", async () => {
    const session = await createE2eSession({
      adapter: "playwright",
      driver: "mock",
      sessionId: "sess_extract",
    });
    try {
      const snapshot = await session.extractFromServer();
      const names = snapshot.elements.map((element) => element.accessibleName);
      expect(names).toEqual(expect.arrayContaining([EN_EMAIL, EN_QUERY, EN_SEARCH, EN_CHECKOUT, EN_DELETE]));
      expect(names).toEqual(expect.arrayContaining([ZH_LOGIN, ZH_SEARCH, ZH_SAVE]));
      const save = snapshot.elements.filter((element) => element.accessibleName === EN_SAVE);
      expect(save.length).toBeGreaterThanOrEqual(2);
      expect(save.every((element) => element.duplicateName.ambiguous)).toBe(true);
    } finally {
      await session.close();
    }
  });
});
