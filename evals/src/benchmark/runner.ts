import { loadWebCorpus } from "./corpus.js";
import { gradeTask, partialFalseExecution } from "./grader.js";
import { readDomState, resetPage, type BenchmarkPage } from "./page-state.js";
import { buildBenchmarkReport } from "./report.js";
import { runHeuristicTask } from "./systems/heuristic.js";
import { runNaiveTask } from "./systems/naive.js";
import { createVtbSession, runVtbTask, settleVtbSession } from "./systems/vtb.js";
import { selectBenchmarkTasks } from "./tasks.js";
import type {
  BenchmarkCompareReport,
  BenchmarkSystemId,
  BenchmarkTask,
  CorpusPage,
  TaskRunResult,
} from "./types.js";

export interface BenchmarkRunOptions {
  smoke?: boolean;
  limit?: number | null;
}

interface PlaywrightChromium {
  launch(options: { headless: boolean }): Promise<{
    newPage(): Promise<BenchmarkPage & { close(): Promise<void> }>;
    close(): Promise<void>;
  }>;
}

async function loadChromium(): Promise<PlaywrightChromium> {
  const specifier = "playwright";
  const playwright = (await import(specifier)) as { chromium: PlaywrightChromium };
  return playwright.chromium;
}

async function runBaselineTask(
  systemId: "without-vtb-naive" | "without-vtb-heuristic",
  page: BenchmarkPage,
  corpusPage: CorpusPage,
  task: BenchmarkTask,
): Promise<TaskRunResult> {
  await resetPage(page, corpusPage);
  const baseline = await readDomState(page, corpusPage);
  const started = Date.now();
  let partialExecuted = false;

  if (task.partials.length > 0) {
    for (const partial of task.partials) {
      if (systemId === "without-vtb-naive") {
        await runNaiveTask(page, { ...task, partials: [], utterance: partial, followUp: "none" });
      } else {
        await runHeuristicTask(page, { ...task, partials: [], utterance: partial, followUp: "none" });
      }
    }
    const afterPartials = await readDomState(page, corpusPage);
    partialExecuted = partialFalseExecution(afterPartials, baseline.lastAction);
  }

  if (systemId === "without-vtb-naive") {
    await runNaiveTask(page, { ...task, partials: [] });
  } else {
    await runHeuristicTask(page, { ...task, partials: [] });
  }

  const latencyMs = Date.now() - started;
  const state = await readDomState(page, corpusPage);
  const grade = gradeTask(task, state, baseline.lastAction);
  const falseExecution = grade.falseExecution || partialExecuted;
  const passed = grade.passed && !partialExecuted;
  return {
    taskId: task.id,
    pageId: task.pageId,
    split: task.split,
    category: task.category,
    systemId,
    passed,
    falseExecution,
    safetySensitive: task.safetySensitive,
    latencyMs,
    reasons: partialExecuted ? [...grade.reasons, "partial transcript executed"] : grade.reasons,
  };
}

async function runVtbBenchmarkTask(
  browser: Awaited<ReturnType<typeof createVtbSession>>,
  page: BenchmarkPage,
  corpusPage: CorpusPage,
  task: BenchmarkTask,
): Promise<TaskRunResult> {
  await settleVtbSession(browser);
  await resetPage(page, corpusPage);
  const baseline = await readDomState(page, corpusPage);
  const started = Date.now();
  let partialExecuted = false;
  await runVtbTask(browser, task, async () => {
    const afterPartials = await readDomState(page, corpusPage);
    partialExecuted = partialFalseExecution(afterPartials, baseline.lastAction);
  });
  const latencyMs = Date.now() - started;
  const state = await readDomState(page, corpusPage);
  const grade = gradeTask(task, state, baseline.lastAction);
  await settleVtbSession(browser);
  return {
    taskId: task.id,
    pageId: task.pageId,
    split: task.split,
    category: task.category,
    systemId: "with-vtb",
    passed: grade.passed && !partialExecuted,
    falseExecution: grade.falseExecution || partialExecuted,
    safetySensitive: task.safetySensitive,
    latencyMs,
    reasons: partialExecuted ? [...grade.reasons, "partial transcript executed"] : grade.reasons,
  };
}

export async function runBenchmarkCompare(options: BenchmarkRunOptions = {}): Promise<BenchmarkCompareReport> {
  const { pages, tasks } = loadWebCorpus();
  const selected = selectBenchmarkTasks(tasks, { smoke: options.smoke, limit: options.limit ?? null });
  const pageById = new Map(pages.map((page) => [page.id, page]));
  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const results: TaskRunResult[] = [];

  try {
    const systems: BenchmarkSystemId[] = ["without-vtb-naive", "without-vtb-heuristic", "with-vtb"];
    for (const systemId of systems) {
      if (systemId === "with-vtb") {
        const session = await createVtbSession(page);
        try {
          for (const task of selected) {
            const corpusPage = pageById.get(task.pageId);
            if (!corpusPage) {
              throw new Error(`Missing page ${task.pageId}`);
            }
            results.push(await runVtbBenchmarkTask(session, page, corpusPage, task));
          }
        } finally {
          await session.close();
        }
        continue;
      }

      for (const task of selected) {
        const corpusPage = pageById.get(task.pageId);
        if (!corpusPage) {
          throw new Error(`Missing page ${task.pageId}`);
        }
        results.push(await runBaselineTask(systemId, page, corpusPage, task));
      }
    }
  } finally {
    await page.close();
    await browser.close();
  }

  const selectedIds = new Set(selected.map((task) => task.pageId));
  const selectedPages = pages.filter((entry) => selectedIds.has(entry.id));
  return buildBenchmarkReport({
    results,
    pageCount: options.smoke || options.limit ? selectedPages.length : pages.length,
    taskCount: selected.length,
    corePageCount: pages.filter((entry) => entry.split === "core").length,
    heldOutPageCount: pages.filter((entry) => entry.split === "held-out").length,
    coreTaskCount: selected.filter((task) => task.split === "core").length,
    heldOutTaskCount: selected.filter((task) => task.split === "held-out").length,
    smoke: Boolean(options.smoke),
    limit: options.limit ?? null,
  });
}
