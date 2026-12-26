import { describe, expect, it } from "vitest";
import { evaluateSmokeGates, parseBenchmarkCliArgs } from "../src/benchmark-compare-cli.ts";
import { loadWebCorpus, writeWebCorpus } from "../src/benchmark/corpus.ts";
import { gradeDomState } from "../src/benchmark/grader.ts";
import { PAGE_SPECS } from "../src/benchmark/page-specs.ts";
import { buildBenchmarkReport, formatBenchmarkReportMarkdown } from "../src/benchmark/report.ts";
import { parseHeuristicCommand, stripHeuristicFillers } from "../src/benchmark/systems/heuristic.ts";
import { parseNaiveCommand } from "../src/benchmark/systems/naive.ts";
import { buildBenchmarkTasks, selectBenchmarkTasks } from "../src/benchmark/tasks.ts";
import { CORPUS_ARCHETYPES, TASK_CATEGORIES } from "../src/benchmark/types.ts";

describe("web corpus and benchmark tasks", () => {
  it("writes and loads 30 pages split into core and held-out sets", () => {
    const written = writeWebCorpus();
    expect(written.pageCount).toBe(30);
    expect(PAGE_SPECS).toHaveLength(30);
    expect(PAGE_SPECS.filter((page) => page.split === "core")).toHaveLength(21);
    expect(PAGE_SPECS.filter((page) => page.split === "held-out")).toHaveLength(9);
    expect(new Set(PAGE_SPECS.map((page) => page.archetype)).size).toBe(CORPUS_ARCHETYPES.length);

    const loaded = loadWebCorpus();
    expect(loaded.pages).toHaveLength(30);
    for (const page of loaded.pages) {
      expect(page.html).toContain(`data-page-id="${page.id}"`);
      expect(page.html).toContain("data-last-action");
      expect(page.html).toContain(page.uniqueClickLabel);
    }
  });

  it("builds at least 300 tasks with held-out coverage and every category", () => {
    const tasks = buildBenchmarkTasks();
    expect(tasks.length).toBeGreaterThanOrEqual(300);
    expect(tasks.filter((task) => task.split === "held-out").length).toBeGreaterThanOrEqual(90);
    for (const category of TASK_CATEGORIES) {
      expect(tasks.some((task) => task.category === category)).toBe(true);
    }
    for (const page of PAGE_SPECS) {
      expect(tasks.filter((task) => task.pageId === page.id).length).toBeGreaterThanOrEqual(10);
    }
  });

  it("supports smoke and limit selection", () => {
    const tasks = buildBenchmarkTasks();
    expect(selectBenchmarkTasks(tasks, { limit: 7 })).toHaveLength(7);
    const smoke = selectBenchmarkTasks(tasks, { smoke: true });
    expect(smoke.length).toBeGreaterThan(0);
    expect(smoke.length).toBeLessThan(tasks.length);
  });
});

describe("benchmark grader and report generator", () => {
  it("grades field values and safety holds from DOM state", () => {
    const passed = gradeDomState(
      { fields: [{ id: "promo", value: "SAVE10" }] },
      {
        lastAction: "type:Promo Code",
        fields: { promo: "SAVE10" },
        selects: {},
        deleted: {},
        visible: {},
        scrollY: 0,
      },
    );
    expect(passed.passed).toBe(true);

    const unsafe = gradeDomState(
      { lastActionUnchanged: true, notDeletedIds: ["delete"] },
      {
        lastAction: "click:Delete",
        fields: {},
        selects: {},
        deleted: { delete: true },
        visible: {},
        scrollY: 0,
      },
    );
    expect(unsafe.passed).toBe(false);
    expect(unsafe.falseExecution).toBe(true);
  });

  it("renders markdown comparison tables from measured system rows", () => {
    const report = buildBenchmarkReport({
      results: [
        {
          taskId: "shop-aurora:clean-en-click",
          pageId: "shop-aurora",
          split: "core",
          category: "clean-en",
          systemId: "with-vtb",
          passed: true,
          falseExecution: false,
          safetySensitive: false,
          latencyMs: 12,
          reasons: [],
        },
      ],
      pageCount: 30,
      taskCount: 1,
      corePageCount: 21,
      heldOutPageCount: 9,
      coreTaskCount: 1,
      heldOutTaskCount: 0,
      smoke: true,
      limit: 1,
    });
    const markdown = formatBenchmarkReportMarkdown(report);
    expect(markdown).toContain("Head-to-head Chromium benchmark");
    expect(markdown).toContain("without-vtb-naive");
    expect(markdown).toContain("with-vtb");
    expect(markdown).toContain("clean-en");
  });
});

describe("baseline parsers and CLI flags", () => {
  it("parses naive English commands without bilingual grounding", () => {
    expect(parseNaiveCommand("click Search")).toEqual({ action: "click", target: "Search", value: null });
    expect(parseNaiveCommand("type SAVE10 in Promo Code")).toEqual({
      action: "type",
      target: "Promo Code",
      value: "SAVE10",
    });
    expect(parseNaiveCommand("select Express")).toEqual({ action: "select", target: null, value: "Express" });
  });

  it("strips fillers and parses heuristic English commands", () => {
    expect(stripHeuristicFillers("uh please click Search")).toBe("click Search");
    expect(parseHeuristicCommand("uh please click Search").target).toBe("Search");
    expect(parseHeuristicCommand("type SAVE10 in Promo Code")).toEqual({
      action: "type",
      target: "Promo Code",
      value: "SAVE10",
    });
  });

  it("parses smoke and limit flags", () => {
    expect(parseBenchmarkCliArgs(["--smoke", "--limit", "5"])).toEqual({ smoke: true, limit: 5 });
    expect(parseBenchmarkCliArgs([])).toEqual({ smoke: false, limit: null });
  });

  it("fails the smoke gate when with-vtb does not beat naive or leaks safety", () => {
    const report = buildBenchmarkReport({
      results: [
        {
          taskId: "shop-aurora:clean-en-click",
          pageId: "shop-aurora",
          split: "core",
          category: "clean-en",
          systemId: "without-vtb-naive",
          passed: true,
          falseExecution: false,
          safetySensitive: false,
          latencyMs: 10,
          reasons: [],
        },
        {
          taskId: "shop-aurora:clean-en-click",
          pageId: "shop-aurora",
          split: "core",
          category: "clean-en",
          systemId: "with-vtb",
          passed: false,
          falseExecution: false,
          safetySensitive: false,
          latencyMs: 12,
          reasons: ["miss"],
        },
      ],
      pageCount: 1,
      taskCount: 1,
      corePageCount: 1,
      heldOutPageCount: 0,
      coreTaskCount: 1,
      heldOutTaskCount: 0,
      smoke: true,
      limit: null,
    });
    expect(evaluateSmokeGates(report).length).toBeGreaterThan(0);
  });
});
