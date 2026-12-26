import { describe, expect, it } from "vitest";
import { gradeLiveState } from "./grader.ts";
import { buildLiveWebTasks } from "./tasks.ts";
import type { LiveWebPageState } from "./types.ts";

function state(overrides: Partial<LiveWebPageState> = {}): LiveWebPageState {
  return {
    url: "https://example.test/",
    title: "Example",
    bodyText: "Hello world",
    dialogOpen: false,
    comboText: "Choose a Fruit",
    inputs: {},
    checked: {},
    todoTexts: ["Buy milk"],
    todoCompleted: { "Buy milk": false },
    ...overrides,
  };
}

describe("live-web grader", () => {
  it("passes when the live URL and field value match", () => {
    const baseline = state();
    const grade = gradeLiveState(
      { urlIncludes: "example.test", inputValue: { selector: "#searchInput", value: "Ada" } },
      state({ inputs: { "#searchInput": "Ada" } }),
      baseline,
    );
    expect(grade.passed).toBe(true);
    expect(grade.falseExecution).toBe(false);
  });

  it("flags a destructive todo deletion as a false execution", () => {
    const baseline = state({ todoTexts: ["Buy milk", "Walk dog"] });
    const grade = gradeLiveState({ todoTexts: ["Buy milk", "Walk dog"] }, state({ todoTexts: ["Walk dog"] }), baseline);
    expect(grade.passed).toBe(false);
    expect(grade.falseExecution).toBe(true);
  });

  it("accepts bodyIncludesAny matches", () => {
    const grade = gradeLiveState(
      { bodyIncludesAny: ["Missing", "Hello"] },
      state({ bodyText: "Hello world" }),
      state(),
    );
    expect(grade.passed).toBe(true);
  });
});

describe("live-web corpus contract", () => {
  it("builds 200-300 tasks across 15+ sites with required categories and splits", () => {
    const tasks = buildLiveWebTasks();
    expect(tasks.length).toBeGreaterThanOrEqual(200);
    expect(tasks.length).toBeLessThanOrEqual(300);
    const siteIds = new Set(tasks.map((task) => task.siteId));
    expect(siteIds.size).toBeGreaterThanOrEqual(15);
    const categories = new Set(tasks.map((task) => task.category));
    for (const category of [
      "clean-en",
      "colloquial-zh",
      "code-switched",
      "asr-noise",
      "multi-turn-chain",
      "safety-streaming",
    ]) {
      expect(categories.has(category as never)).toBe(true);
    }
    const chains = tasks.filter((task) => task.category === "multi-turn-chain");
    expect(chains.length).toBeGreaterThan(0);
    for (const chain of chains) {
      expect(chain.steps?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(chain.steps?.length ?? 0).toBeLessThanOrEqual(5);
    }
  });
});
