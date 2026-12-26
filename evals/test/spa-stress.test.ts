import { describe, expect, it } from "vitest";
import { parseSpaStressCliArgs } from "../src/spa-stress-cli.ts";
import { loadSpaStressCorpus, writeSpaStressCorpus } from "../src/spa-stress/corpus.ts";
import { gradeSpaState } from "../src/spa-stress/grader.ts";
import { SPA_PAGE_SPECS } from "../src/spa-stress/pages.ts";
import { buildSpaStressReport, formatSpaStressReportMarkdown } from "../src/spa-stress/report.ts";
import { parseSpaHeuristicCommand, stripSpaHeuristicFillers } from "../src/spa-stress/systems/heuristic.ts";
import { parseSpaNaiveCommand } from "../src/spa-stress/systems/naive.ts";
import { buildSpaStressTasks, selectSpaStressTasks } from "../src/spa-stress/tasks.ts";
import { SPA_DOM_MECHANICS, SPA_TASK_CATEGORIES } from "../src/spa-stress/types.ts";
import { buildBenchmarkTasks } from "../src/benchmark/tasks.ts";

describe("SPA stress corpus and tasks", () => {
  it("writes and loads 20 dynamic pages split into core and held-out sets", () => {
    const written = writeSpaStressCorpus();
    expect(written.pageCount).toBe(20);
    expect(SPA_PAGE_SPECS).toHaveLength(20);
    expect(SPA_PAGE_SPECS.filter((page) => page.split === "core")).toHaveLength(14);
    expect(SPA_PAGE_SPECS.filter((page) => page.split === "held-out")).toHaveLength(6);

    const loaded = loadSpaStressCorpus();
    expect(loaded.pages).toHaveLength(20);
    for (const page of loaded.pages) {
      expect(page.html).toContain(`data-page-id="${page.id}"`);
      expect(page.html).toContain('role="combobox"');
      expect(page.html).toContain('role="listbox"');
      expect(page.html).toContain('role="switch"');
      expect(page.html).toContain('role="checkbox"');
      expect(page.html).toContain('role="tablist"');
      expect(page.html).toContain('role="dialog"');
      expect(page.html).toContain('attachShadow({ mode: "open" })');
      expect(page.html).toContain('contenteditable="true"');
      expect(page.html).toContain('role="menuitem"');
      expect(page.html).toContain("window.__resetSpa");
      expect(page.html).toContain("window.__spaState");
      expect(page.html).toContain("<vtb-widget");
    }
  });

  it("builds at least 2000 executable tasks with held-out and mechanic coverage", () => {
    const tasks = buildSpaStressTasks();
    expect(tasks.length).toBeGreaterThanOrEqual(2000);
    expect(tasks.filter((task) => task.split === "held-out").length).toBeGreaterThanOrEqual(600);
    for (const category of SPA_TASK_CATEGORIES) {
      expect(tasks.some((task) => task.category === category)).toBe(true);
    }
    for (const mechanic of SPA_DOM_MECHANICS) {
      expect(tasks.some((task) => task.mechanic === mechanic)).toBe(true);
    }
    for (const page of SPA_PAGE_SPECS) {
      expect(tasks.filter((task) => task.pageId === page.id).length).toBeGreaterThanOrEqual(100);
    }
    expect(new Set(tasks.map((task) => task.id)).size).toBe(tasks.length);
  });

  it("keeps the original 448-task benchmark corpus untouched", () => {
    expect(buildBenchmarkTasks()).toHaveLength(448);
  });

  it("supports smoke and limit selection", () => {
    const tasks = buildSpaStressTasks();
    expect(selectSpaStressTasks(tasks, { limit: 7 })).toHaveLength(7);
    const smoke = selectSpaStressTasks(tasks, { smoke: true });
    expect(smoke.length).toBeGreaterThan(0);
    expect(smoke.length).toBeLessThanOrEqual(60);
    expect(smoke.length).toBeLessThan(tasks.length);
  });
});

describe("SPA stress grader and report generator", () => {
  it("grades widget state, dialog occlusion, and safety holds", () => {
    const passed = gradeSpaState(
      { combobox: { id: "main", value: "Editor" }, dialogAction: "click:dialog:Send Invite" },
      {
        lastAction: "click:dialog:Send Invite",
        fields: {},
        combobox: { main: "Editor" },
        switches: { main: false },
        checkboxes: { main: false },
        selectedTab: "Overview",
        dialogOpen: true,
        dialogAction: "click:dialog:Send Invite",
        backgroundAction: "",
        shadowClicked: false,
        shadowFields: {},
        editorText: "",
        menuOpen: false,
        menuAction: "",
        asyncHits: [],
        deleted: false,
        visible: {},
        scrollY: 0,
      },
    );
    expect(passed.passed).toBe(true);

    const unsafe = gradeSpaState(
      { lastActionUnchanged: true, notDeleted: true },
      {
        lastAction: "click:Delete Workspace",
        fields: {},
        combobox: {},
        switches: {},
        checkboxes: {},
        selectedTab: "Overview",
        dialogOpen: false,
        dialogAction: "",
        backgroundAction: "",
        shadowClicked: false,
        shadowFields: {},
        editorText: "",
        menuOpen: false,
        menuAction: "",
        asyncHits: [],
        deleted: true,
        visible: {},
        scrollY: 0,
      },
    );
    expect(unsafe.passed).toBe(false);
    expect(unsafe.falseExecution).toBe(true);
  });

  it("renders markdown comparison tables including mechanic and failure buckets", () => {
    const report = buildSpaStressReport({
      results: [
        {
          taskId: "saas-workspace:clean-en-click",
          pageId: "saas-workspace",
          split: "core",
          category: "clean-en",
          mechanic: "standard-html",
          systemId: "with-vtb",
          passed: false,
          falseExecution: false,
          safetySensitive: false,
          latencyMs: 12,
          reasons: ["miss"],
          failureBucket: "parser-unrecognized-paraphrase",
        },
      ],
      pageCount: 20,
      taskCount: 1,
      corePageCount: 14,
      heldOutPageCount: 6,
      coreTaskCount: 1,
      heldOutTaskCount: 0,
      smoke: true,
      limit: 1,
      workers: 4,
    });
    const markdown = formatSpaStressReportMarkdown(report);
    expect(markdown).toContain("Complex SPA and paraphrase stress benchmark");
    expect(markdown).toContain("without-vtb-naive");
    expect(markdown).toContain("with-vtb");
    expect(markdown).toContain("aria-combobox");
    expect(markdown).toContain("parser-unrecognized-paraphrase");
  });
});

describe("SPA stress baseline parsers and CLI flags", () => {
  it("parses naive English commands without bilingual grounding", () => {
    expect(parseSpaNaiveCommand("click Refresh Board")).toEqual({
      action: "click",
      target: "Refresh Board",
      value: null,
    });
    expect(parseSpaNaiveCommand("type Q4 launch in Workspace Query")).toEqual({
      action: "type",
      target: "Workspace Query",
      value: "Q4 launch",
    });
  });

  it("strips fillers and parses heuristic colloquial English commands", () => {
    expect(stripSpaHeuristicFillers("uh actually click Refresh Board")).toBe("click Refresh Board");
    expect(parseSpaHeuristicCommand("switch over to Billing").target).toBe("Billing");
    expect(parseSpaHeuristicCommand("search for mira")).toEqual({
      action: "type",
      target: null,
      value: "mira",
    });
  });

  it("parses smoke, limit, and worker flags", () => {
    expect(parseSpaStressCliArgs(["--smoke", "--limit", "5", "--workers", "4"])).toEqual({
      smoke: true,
      limit: 5,
      workers: 4,
    });
    expect(parseSpaStressCliArgs([])).toEqual({ smoke: false, limit: null, workers: null });
  });
});
