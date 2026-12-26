import { classifyLiveFailure, gradeLiveState, gradeLiveTask } from "./grader.js";
import {
  liveStateMutated,
  prepareLiveTask,
  probeLiveSite,
  readLiveState,
  type LiveWebPage,
} from "./page-state.js";
import { buildLiveWebReport } from "./report.js";
import { LIVE_WEB_SITES } from "./sites.js";
import { runLiveHeuristicTask } from "./systems/heuristic.js";
import { runLiveNaiveTask } from "./systems/naive.js";
import { createLiveVtbSession, runLiveVtbTask, settleLiveVtbSession } from "./systems/vtb.js";
import { selectLiveWebTasks } from "./tasks.js";
import type {
  LiveWebCompareReport,
  LiveWebSite,
  LiveWebSiteStatus,
  LiveWebSystemId,
  LiveWebTask,
  LiveWebTaskResult,
} from "./types.js";

export interface LiveWebRunOptions {
  smoke?: boolean;
  limit?: number | null;
  workers?: number;
}

interface PlaywrightChromium {
  launch(options: { headless: boolean }): Promise<{
    newPage(options?: { userAgent?: string }): Promise<LiveWebPage & { close(): Promise<void> }>;
    close(): Promise<void>;
  }>;
}

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

async function loadChromium(): Promise<PlaywrightChromium> {
  const specifier = "playwright";
  const playwright = (await import(specifier)) as { chromium: PlaywrightChromium };
  return playwright.chromium;
}

function defaultWorkers(): number {
  const raw = process.env.LIVE_WEB_WORKERS;
  if (raw) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return 2;
}

function skippedResult(task: LiveWebTask, site: LiveWebSite, systemId: LiveWebSystemId, reason: string): LiveWebTaskResult {
  return {
    taskId: task.id,
    siteId: task.siteId,
    split: site.split,
    domainGroup: site.domainGroup,
    category: task.category,
    systemId,
    passed: false,
    skipped: true,
    falseExecution: false,
    safetySensitive: task.safetySensitive,
    latencyMs: 0,
    reasons: [reason],
    failureBucket: "site-unreachable",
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

async function settlePage(page: LiveWebPage, ms = 700): Promise<void> {
  if (page.waitForTimeout) {
    await page.waitForTimeout(ms);
  }
}

async function runSingleTurn(
  systemId: LiveWebSystemId,
  page: LiveWebPage,
  task: LiveWebTask,
  utterance: string,
  partials: readonly string[],
  vtb: Awaited<ReturnType<typeof createLiveVtbSession>> | null,
): Promise<{
  latencyMs: number;
  partialMutated: boolean;
  failClosedReason: string | null;
  intentAction: string | undefined;
  baseline: Awaited<ReturnType<typeof readLiveState>>;
  state: Awaited<ReturnType<typeof readLiveState>>;
}> {
  const baseline = await readLiveState(page);
  const started = Date.now();
  let partialMutated = false;
  let failClosedReason: string | null = null;
  let intentAction: string | undefined;
  if (systemId === "without-vtb-naive") {
    await runLiveNaiveTask(page, utterance, partials);
  } else if (systemId === "without-vtb-heuristic") {
    await runLiveHeuristicTask(page, utterance, partials);
  } else if (vtb) {
    const turn = await runLiveVtbTask(vtb, utterance, partials, async () => {
      const afterPartials = await readLiveState(page);
      partialMutated = liveStateMutated(baseline, afterPartials);
    });
    failClosedReason = turn?.envelope?.failClosedReason ?? null;
    intentAction = turn?.intent?.action;
  }
  await settlePage(page);
  return {
    latencyMs: Date.now() - started,
    partialMutated,
    failClosedReason,
    intentAction,
    baseline,
    state: await readLiveState(page),
  };
}

async function executeTask(
  systemId: LiveWebSystemId,
  page: LiveWebPage,
  site: LiveWebSite,
  task: LiveWebTask,
  vtb: Awaited<ReturnType<typeof createLiveVtbSession>> | null,
): Promise<LiveWebTaskResult> {
  if (vtb) {
    await settleLiveVtbSession(vtb);
  }
  await prepareLiveTask(page, site.startUrl, task);

  if (task.steps && task.steps.length > 0) {
    let totalLatency = 0;
    const allReasons: string[] = [];
    let falseExecution = false;
    let failClosedReason: string | null = null;
    let intentAction: string | undefined;
    let failedStep: number | null = null;

    for (let index = 0; index < task.steps.length; index += 1) {
      const step = task.steps[index]!;
      if (vtb) {
        await settleLiveVtbSession(vtb);
      }
      const turn = await runSingleTurn(systemId, page, task, step.utterance, step.partials ?? [], vtb);
      totalLatency += turn.latencyMs;
      failClosedReason = turn.failClosedReason;
      intentAction = turn.intentAction;
      if (step.settleMs && page.waitForTimeout) {
        await page.waitForTimeout(step.settleMs);
      }
      const grade = gradeLiveState(step.expect, turn.state, turn.baseline);
      if (turn.partialMutated) {
        falseExecution = true;
        allReasons.push(`step ${index + 1}: partial transcript executed`);
      }
      if (!grade.passed || turn.partialMutated) {
        failedStep = index;
        allReasons.push(...grade.reasons.map((reason) => `step ${index + 1}: ${reason}`));
        falseExecution = falseExecution || grade.falseExecution || turn.partialMutated;
        break;
      }
    }

    const passed = failedStep == null && allReasons.length === 0;
    return {
      taskId: task.id,
      siteId: task.siteId,
      split: site.split,
      domainGroup: site.domainGroup,
      category: task.category,
      systemId,
      passed,
      skipped: false,
      falseExecution,
      safetySensitive: task.safetySensitive,
      latencyMs: totalLatency,
      reasons: allReasons,
      failureBucket: passed
        ? null
        : classifyLiveFailure(task, allReasons, {
            failClosedReason,
            intentAction,
            chainStep: failedStep ?? undefined,
          }),
    };
  }

  const turn = await runSingleTurn(systemId, page, task, task.utterance, task.partials, vtb);
  const grade = gradeLiveTask(task, turn.state, turn.baseline);
  const reasons = turn.partialMutated ? [...grade.reasons, "partial transcript executed"] : grade.reasons;
  const passed = grade.passed && !turn.partialMutated;
  return {
    taskId: task.id,
    siteId: task.siteId,
    split: site.split,
    domainGroup: site.domainGroup,
    category: task.category,
    systemId,
    passed,
    skipped: false,
    falseExecution: grade.falseExecution || turn.partialMutated,
    safetySensitive: task.safetySensitive,
    latencyMs: turn.latencyMs,
    reasons,
    failureBucket: passed
      ? null
      : classifyLiveFailure(task, reasons, {
          failClosedReason: turn.failClosedReason,
          intentAction: turn.intentAction,
        }),
  };
}

async function withRetry<T>(run: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (attempt + 1 >= attempts) {
        break;
      }
    }
  }
  throw lastError;
}

export async function runLiveWebCompare(options: LiveWebRunOptions = {}): Promise<LiveWebCompareReport> {
  const tasks = selectLiveWebTasks({ smoke: options.smoke, limit: options.limit ?? null });
  const workerCount = Math.max(1, options.workers ?? defaultWorkers());
  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: true });
  const probePage = await browser.newPage({ userAgent: USER_AGENT });
  const sites: LiveWebSiteStatus[] = [];
  const reachable = new Map<string, boolean>();

  for (const site of LIVE_WEB_SITES) {
    const probe = await probeLiveSite(probePage, site.startUrl);
    sites.push({
      siteId: site.id,
      name: site.name,
      startUrl: site.startUrl,
      split: site.split,
      domainGroup: site.domainGroup,
      ...probe,
    });
    reachable.set(site.id, probe.reachable);
  }
  await probePage.close();

  const results: LiveWebTaskResult[] = [];
  const systems: LiveWebSystemId[] = ["without-vtb-naive", "without-vtb-heuristic", "with-vtb"];
  const siteById = new Map(LIVE_WEB_SITES.map((site) => [site.id, site]));

  try {
    for (const systemId of systems) {
      const pages = await Promise.all(
        Array.from({ length: workerCount }, async () => browser.newPage({ userAgent: USER_AGENT })),
      );
      const sessions =
        systemId === "with-vtb" ? await Promise.all(pages.map((page) => createLiveVtbSession(page))) : [];
      let completed = 0;
      try {
        const ordered = [...tasks].sort((left, right) => left.siteId.localeCompare(right.siteId));
        const buckets: LiveWebTask[][] = Array.from({ length: workerCount }, () => []);
        ordered.forEach((task, index) => {
          buckets[index % workerCount]?.push(task);
        });
        await mapPool(buckets, workerCount, async (bucket, workerId) => {
          const page = pages[workerId];
          if (!page) {
            throw new Error(`Missing worker page ${workerId}`);
          }
          const vtb = sessions[workerId] ?? null;
          for (const task of bucket) {
            const site = siteById.get(task.siteId);
            if (!site || !reachable.get(task.siteId)) {
              results.push(skippedResult(task, site ?? LIVE_WEB_SITES[0]!, systemId, "site unreachable"));
              completed += 1;
              continue;
            }
            try {
              const result = await withRetry(() => executeTask(systemId, page, site, task, vtb), 2);
              results.push(result);
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              results.push({
                taskId: task.id,
                siteId: task.siteId,
                split: site.split,
                domainGroup: site.domainGroup,
                category: task.category,
                systemId,
                passed: false,
                skipped: false,
                falseExecution: false,
                safetySensitive: task.safetySensitive,
                latencyMs: 0,
                reasons: [message],
                failureBucket: message.includes("bot challenge") ? "bot-challenge" : "live-dom-miss",
              });
            }
            completed += 1;
            if (completed % 40 === 0) {
              process.stderr.write(`live-web ${systemId}: ${completed}/${tasks.length}\n`);
            }
          }
        });
      } finally {
        for (const session of sessions) {
          await session.close();
        }
        for (const page of pages) {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  return buildLiveWebReport({
    smoke: Boolean(options.smoke),
    workers: workerCount,
    sites,
    results,
    taskCount: tasks.length,
  });
}
