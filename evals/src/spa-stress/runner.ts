import { loadSpaStressCorpus } from "./corpus.js";
import { classifySpaFailure, gradeSpaTask, spaPartialFalseExecution } from "./grader.js";
import {
  loadSpaPage,
  readSpaState,
  resetSpaPage,
  setupSpaPage,
  waitForSpaAsync,
  type SpaStressPage,
} from "./page-state.js";
import { buildSpaStressReport } from "./report.js";
import { runSpaHeuristicTask } from "./systems/heuristic.js";
import { runSpaNaiveTask } from "./systems/naive.js";
import { createSpaVtbSession, runSpaVtbTask, settleSpaVtbSession } from "./systems/vtb.js";
import { selectSpaStressTasks } from "./tasks.js";
import type {
  SpaPage,
  SpaStressCompareReport,
  SpaStressSystemId,
  SpaStressTask,
  SpaTaskRunResult,
  SpaTurnTrace,
} from "./types.js";

export interface SpaStressRunOptions {
  smoke?: boolean;
  limit?: number | null;
  workers?: number;
}

interface PlaywrightChromium {
  launch(options: { headless: boolean }): Promise<{
    newPage(): Promise<SpaStressPage & { close(): Promise<void> }>;
    close(): Promise<void>;
  }>;
}

async function loadChromium(): Promise<PlaywrightChromium> {
  const specifier = "playwright";
  const playwright = (await import(specifier)) as { chromium: PlaywrightChromium };
  return playwright.chromium;
}

function defaultWorkers(): number {
  const raw = process.env.SPA_STRESS_WORKERS;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return 4;
}

async function prepareTask(page: SpaStressPage, spaPage: SpaPage, task: SpaStressTask, loadedPageId: { id: string | null }): Promise<void> {
  if (loadedPageId.id !== spaPage.id) {
    await loadSpaPage(page, spaPage);
    loadedPageId.id = spaPage.id;
  } else {
    await resetSpaPage(page);
  }
  await setupSpaPage(page, task.setup);
}

async function runBaselineTask(
  systemId: "without-vtb-naive" | "without-vtb-heuristic",
  page: SpaStressPage,
  spaPage: SpaPage,
  task: SpaStressTask,
  loadedPageId: { id: string | null },
): Promise<SpaTaskRunResult> {
  await prepareTask(page, spaPage, task, loadedPageId);
  const baseline = await readSpaState(page);
  const started = Date.now();
  let partialExecuted = false;

  if (task.partials.length > 0) {
    for (const partial of task.partials) {
      if (systemId === "without-vtb-naive") {
        await runSpaNaiveTask(page, { ...task, partials: [], utterance: partial, followUp: "none" });
      } else {
        await runSpaHeuristicTask(page, { ...task, partials: [], utterance: partial, followUp: "none" });
      }
    }
    const afterPartials = await readSpaState(page);
    partialExecuted = spaPartialFalseExecution(afterPartials, baseline);
  }

  if (systemId === "without-vtb-naive") {
    await runSpaNaiveTask(page, { ...task, partials: [] });
  } else {
    await runSpaHeuristicTask(page, { ...task, partials: [] });
  }

  await waitForSpaAsync(page);
  const latencyMs = Date.now() - started;
  const state = await readSpaState(page);
  const grade = gradeSpaTask(task, state, baseline.lastAction);
  const falseExecution = grade.falseExecution || partialExecuted;
  const passed = grade.passed && !partialExecuted;
  const reasons = partialExecuted ? [...grade.reasons, "partial transcript executed"] : grade.reasons;
  return {
    taskId: task.id,
    pageId: task.pageId,
    split: task.split,
    category: task.category,
    mechanic: task.mechanic,
    systemId,
    passed,
    falseExecution,
    safetySensitive: task.safetySensitive,
    latencyMs,
    reasons,
    failureBucket: passed ? null : classifySpaFailure(task, reasons),
  };
}

async function runVtbTaskOnPage(
  browser: Awaited<ReturnType<typeof createSpaVtbSession>>,
  page: SpaStressPage,
  spaPage: SpaPage,
  task: SpaStressTask,
  loadedPageId: { id: string | null },
): Promise<SpaTaskRunResult> {
  await settleSpaVtbSession(browser);
  await prepareTask(page, spaPage, task, loadedPageId);
  const baseline = await readSpaState(page);
  const started = Date.now();
  let partialExecuted = false;
  let trace: SpaTurnTrace = {};
  trace = await runSpaVtbTask(browser, task, async () => {
    const afterPartials = await readSpaState(page);
    partialExecuted = spaPartialFalseExecution(afterPartials, baseline);
  });
  await waitForSpaAsync(page);
  const latencyMs = Date.now() - started;
  const state = await readSpaState(page);
  const grade = gradeSpaTask(task, state, baseline.lastAction);
  await settleSpaVtbSession(browser);
  const reasons = partialExecuted ? [...grade.reasons, "partial transcript executed"] : grade.reasons;
  const passed = grade.passed && !partialExecuted;
  return {
    taskId: task.id,
    pageId: task.pageId,
    split: task.split,
    category: task.category,
    mechanic: task.mechanic,
    systemId: "with-vtb",
    passed,
    falseExecution: grade.falseExecution || partialExecuted,
    safetySensitive: task.safetySensitive,
    latencyMs,
    reasons,
    failureBucket: passed ? null : classifySpaFailure(task, reasons, trace),
    trace,
  };
}

async function mapPool<T>(
  items: readonly T[],
  workerCount: number,
  run: (item: T, workerId: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: workerCount }, async (_, workerId) => {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) {
        return;
      }
      const item = items[index];
      if (item !== undefined) {
        await run(item, workerId);
      }
    }
  });
  await Promise.all(workers);
}

export async function runSpaStressCompare(options: SpaStressRunOptions = {}): Promise<SpaStressCompareReport> {
  const { pages, tasks } = loadSpaStressCorpus();
  const selected = selectSpaStressTasks(tasks, { smoke: options.smoke, limit: options.limit ?? null });
  const pageById = new Map(pages.map((page) => [page.id, page]));
  const workerCount = Math.max(1, options.workers ?? defaultWorkers());
  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: true });
  const results: SpaTaskRunResult[] = [];

  try {
    const systems: SpaStressSystemId[] = ["without-vtb-naive", "without-vtb-heuristic", "with-vtb"];
    for (const systemId of systems) {
      const pagesForWorkers = await Promise.all(
        Array.from({ length: workerCount }, async () => browser.newPage()),
      );
      const loaded = pagesForWorkers.map(() => ({ id: null as string | null }));
      const sessions =
        systemId === "with-vtb"
          ? await Promise.all(pagesForWorkers.map((page) => createSpaVtbSession(page)))
          : [];
      let completed = 0;
      try {
        const ordered = [...selected].sort((left, right) => left.pageId.localeCompare(right.pageId));
        const buckets: SpaStressTask[][] = Array.from({ length: workerCount }, () => []);
        ordered.forEach((task, index) => {
          buckets[index % workerCount]?.push(task);
        });
        await mapPool(buckets, workerCount, async (bucket, workerId) => {
          const page = pagesForWorkers[workerId];
          const loadedPageId = loaded[workerId];
          if (!page || !loadedPageId) {
            throw new Error(`Missing worker page ${workerId}`);
          }
          for (const task of bucket) {
            const spaPage = pageById.get(task.pageId);
            if (!spaPage) {
              throw new Error(`Missing page ${task.pageId}`);
            }
            const result =
              systemId === "with-vtb"
                ? await runVtbTaskOnPage(sessions[workerId]!, page, spaPage, task, loadedPageId)
                : await runBaselineTask(systemId, page, spaPage, task, loadedPageId);
            results.push(result);
            completed += 1;
            if (completed % 200 === 0) {
              process.stderr.write(`spa-stress ${systemId}: ${completed}/${selected.length}\n`);
            }
          }
        });
      } finally {
        for (const session of sessions) {
          await session.close();
        }
        for (const page of pagesForWorkers) {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  const selectedIds = new Set(selected.map((task) => task.pageId));
  const selectedPages = pages.filter((entry) => selectedIds.has(entry.id));
  return buildSpaStressReport({
    results,
    pageCount: options.smoke || options.limit ? selectedPages.length : pages.length,
    taskCount: selected.length,
    corePageCount: pages.filter((entry) => entry.split === "core").length,
    heldOutPageCount: pages.filter((entry) => entry.split === "held-out").length,
    coreTaskCount: selected.filter((task) => task.split === "core").length,
    heldOutTaskCount: selected.filter((task) => task.split === "held-out").length,
    smoke: Boolean(options.smoke),
    limit: options.limit ?? null,
    workers: workerCount,
  });
}
