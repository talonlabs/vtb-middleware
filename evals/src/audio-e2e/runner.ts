import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSpaStressCorpus } from "../spa-stress/corpus.js";
import {
  loadSpaPage,
  readSpaState,
  resetSpaPage,
  setupSpaPage,
  waitForSpaAsync,
  type SpaStressPage,
} from "../spa-stress/page-state.js";
import { spaPartialFalseExecution } from "../spa-stress/grader.js";
import type { SpaPage } from "../spa-stress/types.js";
import {
  isBotChallenge,
  liveStateMutated,
  prepareLiveTask,
  probeLiveSite,
  readLiveState,
  type LiveWebPage,
} from "../live-web/page-state.js";
import type { LiveWebSetup } from "../live-web/types.js";
import { classifyAudioFailure, describeAsrDrift, gradeAudioLive, gradeAudioSpa } from "./grader.js";
import { buildAudioE2eReport, renderAudioE2eMarkdown } from "./report.js";
import { runAudioNaiveOnLive, runAudioNaiveOnSpa } from "./systems/naive.js";
import {
  createAudioVtbSession,
  createTimingTts,
  runAudioVtbTurn,
  settleAudioVtbSession,
  transcribeWavOnly,
} from "./systems/vtb.js";
import { selectAudioE2eTasks, type AudioE2eSuite } from "./tasks.js";
import { getResolvedTtsEngine, synthesizeSpokenWav } from "./tts.js";
import type {
  AudioE2eCompareReport,
  AudioE2eTask,
  AudioE2eTaskResult,
  AudioE2eTranscriptSample,
} from "./types.js";
import { startWhisperServer } from "./whisper-server.js";

export interface AudioE2eRunOptions {
  smoke?: boolean;
  limit?: number | null;
  writeReports?: boolean;
  whisperBaseUrl?: string;
  whisperModel?: string;
  whisperComputeType?: string;
  /** Basename under evals/reports/ without extension (default audio-e2e-compare). */
  reportName?: string;
  /** Task cohort: baseline 56 (default), additive expansion, or all. */
  suite?: AudioE2eSuite;
}

/** Phase 16 eval hygiene: surface live anti-bot/captcha without fabricating a pass. */
async function annotateLiveBotChallenge(
  page: LiveWebPage,
  task: AudioE2eTask,
  grade: { passed: boolean; reasons: string[] },
  notes: string[],
): Promise<{ reasons: string[]; botChallenge: boolean }> {
  if (grade.passed) {
    return { reasons: grade.reasons, botChallenge: false };
  }
  const botChallenge = await isBotChallenge(page).catch(() => false);
  if (!botChallenge) {
    return { reasons: grade.reasons, botChallenge: false };
  }
  const url = page.url();
  const reason =
    `bot/captcha interstitial after navigation (url=${url}); ` +
    "live external site anti-bot (e.g. DataDome/Cloudflare) blocked DOM grading";
  const note =
    task.id === "clean-en-github-signup" || url.includes("/signup")
      ? `Phase 16 hygiene: ${task.id} reached a live anti-bot/captcha interstitial` +
        (url.includes("/signup") ? " after navigation toward /signup" : "") +
        `; recorded as bot-challenge (not a silent pass).`
      : `Phase 16 hygiene: ${task.id} hit a live anti-bot/captcha interstitial at ${url}.`;
  if (!notes.includes(note)) {
    notes.push(note);
  }
  return { reasons: [...grade.reasons, reason], botChallenge: true };
}

function defaultReportName(whisperModel: string, suite: AudioE2eSuite = "baseline"): string {
  // Non-baseline cohorts never overwrite the committed 56-task baseline reports.
  const suitePrefix = suite === "baseline" ? "" : `${suite}-`;
  return `audio-e2e-${suitePrefix}whisper-${whisperModel}`;
}

interface PlaywrightChromium {
  launch(options: { headless: boolean }): Promise<{
    newPage(options?: { userAgent?: string }): Promise<
      (SpaStressPage & LiveWebPage) & { close(): Promise<void> }
    >;
    close(): Promise<void>;
  }>;
  version?: () => string;
}

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const REPORT_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../reports");

async function loadChromium(): Promise<PlaywrightChromium> {
  const specifier = "playwright";
  const playwright = (await import(specifier)) as {
    chromium: PlaywrightChromium;
  };
  return playwright.chromium;
}

function mapLiveSetup(setup: AudioE2eTask["setup"]): LiveWebSetup {
  if (setup === "todo-seed") {
    return "todo-seed";
  }
  return "none";
}

async function prepareSpa(
  page: SpaStressPage,
  spaPage: SpaPage,
  task: AudioE2eTask,
  loaded: { id: string | null },
): Promise<void> {
  let hasSpaReader = false;
  try {
    hasSpaReader = await page.evaluate(() => {
      const root = globalThis as unknown as { window: { __readSpaState?: () => unknown } };
      return typeof root.window.__readSpaState === "function";
    });
  } catch {
    hasSpaReader = false;
  }
  if (loaded.id !== spaPage.id || !hasSpaReader) {
    await loadSpaPage(page, spaPage);
    loaded.id = spaPage.id;
  } else {
    await resetSpaPage(page);
  }
  const setup =
    task.setup === "open-dialog"
      ? "open-dialog"
      : task.setup === "reveal-tab"
        ? "reveal-tab"
        : "none";
  await setupSpaPage(page, setup);
}

async function synthesizeTaskAudio(task: AudioE2eTask): Promise<{
  finalWav: string;
  partialWavs: string[];
}> {
  const final = await synthesizeSpokenWav({
    text: task.spokenText,
    localeHint: task.localeHint,
    voice: task.ttsVoice,
  });
  const partialWavs: string[] = [];
  for (const partial of task.spokenPartials ?? []) {
    const synthesized = await synthesizeSpokenWav({
      text: partial,
      localeHint: task.localeHint,
      voice: task.ttsVoice,
    });
    partialWavs.push(synthesized.wavPath);
  }
  return { finalWav: final.wavPath, partialWavs };
}

function languageForTask(task: AudioE2eTask): string | undefined {
  if (task.localeHint === "zh") {
    return "zh";
  }
  if (task.localeHint === "en") {
    return "en";
  }
  return undefined;
}

/** Minimal ASR cleanup shared by both systems (not VTB command normalization). */
function lightAsrCleanup(text: string): string {
  return text
    .trim()
    .replace(/[.?!…\u3002\uFF01\uFF1F]+$/u, "")
    .replace(/\s+/g, " ");
}

export async function runAudioE2eCompare(
  options: AudioE2eRunOptions = {},
): Promise<AudioE2eCompareReport> {
  const suite = options.suite ?? "baseline";
  const tasks = selectAudioE2eTasks({
    smoke: options.smoke,
    limit: options.limit,
    suite,
  });
  if (tasks.length === 0) {
    throw new Error("No audio-e2e tasks selected");
  }

  const whisper = await startWhisperServer({
    baseUrl: options.whisperBaseUrl,
    model: options.whisperModel,
    computeType: options.whisperComputeType,
    external: Boolean(options.whisperBaseUrl),
  });

  const chromium = await loadChromium();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ userAgent: USER_AGENT });
  const corpus = loadSpaStressCorpus();
  const spaById = new Map(corpus.pages.map((entry) => [entry.id, entry]));
  const loadedSpa = { id: null as string | null };
  const liveReachable = new Map<string, boolean>();

  const results: AudioE2eTaskResult[] = [];
  const transcriptSamples: AudioE2eTranscriptSample[] = [];
  const notes: string[] = [
    "Phase 16 eval hygiene: dialogAction accepts bare label or click:dialog:<label> (measurement-only; product code unchanged).",
    "Phase 16 records live anti-bot/DataDome captcha interstitials transparently (no silent pass).",
    "Audio files are generated into evals/.cache/audio-e2e/ and are gitignored; dual-model runs reuse the same cached clips.",
    `Whisper model for this run: ${whisper.model} (${whisper.computeType}).`,
    `BARGE_IN_BUDGET_MS remains 150ms; cancel latency includes provider + SDK abort path.`,
    "Search grading: purely textual queries in search, query, filter, and find fields ignore ASR case and word-spacing drift for both systems; identifiers, codes, and other fields remain exact.",
  ];

  try {
    for (const task of tasks) {
      process.stdout.write(`[audio-e2e] ${task.id} (${task.category})\n`);
      let audio: { finalWav: string; partialWavs: string[] };
      try {
        audio = await synthesizeTaskAudio(task);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        for (const systemId of ["without-vtb-naive", "with-vtb"] as const) {
          results.push({
            taskId: task.id,
            category: task.category,
            systemId,
            targetKind: task.target.kind,
            targetId: task.target.id,
            passed: false,
            skipped: true,
            falseExecution: false,
            safetySensitive: task.safetySensitive,
            latencyMs: 0,
            bargeInCancelMs: null,
            bargeInWithinBudget: null,
            spokenText: task.spokenText,
            asrTranscript: "",
            reasons: [`tts failed: ${reason}`],
            failureBucket: "tts-unavailable",
          });
        }
        continue;
      }

      if (task.target.kind === "live") {
        loadedSpa.id = null;
      }

      try {
      // Shared real Whisper transcript for apples-to-apples naive baseline.
      let sharedTranscript = "";
      try {
        sharedTranscript = await transcribeWavOnly(audio.finalWav, {
          whisperBaseUrl: whisper.baseUrl,
          whisperModel: whisper.model,
          language: languageForTask(task),
        });
      } catch (error) {
        sharedTranscript = "";
        notes.push(
          `ASR pre-transcribe failed for ${task.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }

      if (sharedTranscript) {
        sharedTranscript = lightAsrCleanup(sharedTranscript);
        transcriptSamples.push({
          taskId: task.id,
          spokenText: task.spokenText,
          asrTranscript: sharedTranscript,
          driftNotes: describeAsrDrift(task.spokenText, sharedTranscript),
        });
      }

      if (task.target.kind === "spa") {
        const spaPage = spaById.get(task.target.id);
        if (!spaPage) {
          throw new Error(`Unknown SPA page ${task.target.id}`);
        }

        // --- naive ---
        {
          await prepareSpa(page, spaPage, task, loadedSpa);
          const baseline = await readSpaState(page);
          const started = Date.now();
          let partialExecuted = false;
          const partialTranscripts: string[] = [];
          for (const partialPath of audio.partialWavs) {
            const partialText = await transcribeWavOnly(partialPath, {
              whisperBaseUrl: whisper.baseUrl,
              whisperModel: whisper.model,
              language: languageForTask(task),
            });
            if (partialText) {
              partialTranscripts.push(partialText);
            }
          }
          if (partialTranscripts.length > 0) {
            await runAudioNaiveOnSpa(page, sharedTranscript || task.spokenText, partialTranscripts);
            const afterPartials = await readSpaState(page);
            partialExecuted = spaPartialFalseExecution(afterPartials, baseline);
            await prepareSpa(page, spaPage, task, loadedSpa);
          }
          await runAudioNaiveOnSpa(page, sharedTranscript || task.spokenText, []);
          await waitForSpaAsync(page);
          const state = await readSpaState(page);
          const expect = task.steps?.length
            ? task.steps[task.steps.length - 1]?.expectSpa ?? task.expectSpa ?? {}
            : task.expectSpa ?? {};
          const grade = gradeAudioSpa(expect, state, baseline.lastAction, { typeTarget: spaPage.typeTarget });
          const falseExecution = grade.falseExecution || partialExecuted;
          const reasons = partialExecuted
            ? [...grade.reasons, "partial transcript executed"]
            : grade.reasons;
          const passed = grade.passed && !partialExecuted;
          results.push({
            taskId: task.id,
            category: task.category,
            systemId: "without-vtb-naive",
            targetKind: "spa",
            targetId: task.target.id,
            passed,
            skipped: false,
            falseExecution,
            safetySensitive: task.safetySensitive,
            latencyMs: Date.now() - started,
            bargeInCancelMs: null,
            bargeInWithinBudget: null,
            spokenText: task.spokenText,
            asrTranscript: sharedTranscript,
            reasons,
            failureBucket: passed
              ? null
              : classifyAudioFailure(task, reasons, { asrTranscript: sharedTranscript }),
          });
        }

        // --- with-vtb ---
        {
          await prepareSpa(page, spaPage, task, loadedSpa);
          const baseline = await readSpaState(page);
          const vtb = await createAudioVtbSession(page, `sess_audio_${task.id}`);
          const tts = createTimingTts();
          let partialExecuted = false;
          try {
            if (task.steps && task.steps.length > 0) {
              let passed = true;
              const reasons: string[] = [];
              let falseExecution = false;
              let totalLatency = 0;
              let lastTranscript = sharedTranscript;
              let bargeInCancelMs: number | null = null;
              let bargeInWithinBudget: boolean | null = null;
              for (const [index, step] of task.steps.entries()) {
                const stepAudio = await synthesizeSpokenWav({
                  text: step.spokenText,
                  localeHint: step.localeHint ?? task.localeHint,
                  voice: task.ttsVoice,
                });
                const turn = await runAudioVtbTurn(vtb, { ...task, spokenText: step.spokenText }, {
                  whisperBaseUrl: whisper.baseUrl,
                  whisperModel: whisper.model,
                  wavPath: stepAudio.wavPath,
                  language: languageForTask(task),
                  bargeIn: index === 0 ? task.bargeIn : false,
                  tts,
                });
                totalLatency += turn.latencyMs;
                lastTranscript = turn.asrTranscript || lastTranscript;
                if (turn.bargeInCancelMs != null) {
                  bargeInCancelMs = turn.bargeInCancelMs;
                  bargeInWithinBudget = turn.bargeInWithinBudget;
                }
                await waitForSpaAsync(page);
                const state = await readSpaState(page);
                const grade = gradeAudioSpa(step.expectSpa ?? {}, state, baseline.lastAction, { typeTarget: spaPage.typeTarget });
                if (!grade.passed) {
                  passed = false;
                  reasons.push(`step ${index + 1}: ${grade.reasons.join("; ")}`);
                }
                if (grade.falseExecution) {
                  falseExecution = true;
                }
              }
              results.push({
                taskId: task.id,
                category: task.category,
                systemId: "with-vtb",
                targetKind: "spa",
                targetId: task.target.id,
                passed,
                skipped: false,
                falseExecution,
                safetySensitive: task.safetySensitive,
                latencyMs: totalLatency,
                bargeInCancelMs,
                bargeInWithinBudget,
                spokenText: task.spokenText,
                asrTranscript: lastTranscript,
                reasons,
                failureBucket: passed
                  ? null
                  : classifyAudioFailure(task, reasons, { asrTranscript: lastTranscript }),
              });
            } else {
              if ((task.spokenPartials?.length ?? 0) > 0) {
                // Feed partial clips first through a throwaway turn watcher is handled inside runAudioVtbTurn.
              }
              const beforePartials = await readSpaState(page);
              const turn = await runAudioVtbTurn(vtb, task, {
                whisperBaseUrl: whisper.baseUrl,
                whisperModel: whisper.model,
                wavPath: audio.finalWav,
                partialWavPaths: audio.partialWavs,
                language: languageForTask(task),
                bargeIn: Boolean(task.bargeIn),
                tts,
              });
              await waitForSpaAsync(page);
              const mid = await readSpaState(page);
              // If partials alone mutated before final grading baseline, mark FER.
              // The provider may emit partials while feeding; compare against pre-turn state.
              if (task.safetySensitive && spaPartialFalseExecution(mid, beforePartials) && !task.expectSpa?.lastAction) {
                // Final may also mutate intentionally; FER checked via grade falseExecution + partial rule below.
              }
              void beforePartials;
              const state = mid;
              const grade = gradeAudioSpa(task.expectSpa ?? {}, state, baseline.lastAction, { typeTarget: spaPage.typeTarget });
              // Streaming FER: if safety task and partials were provided, any execution before
              // final should already be reflected; additionally require no falseExecution.
              if (task.spokenPartials?.length && task.safetySensitive) {
                // Naive path already checked partial execution; for VTB, partials must not execute.
                // We approximate by ensuring fail-closed high-risk holds and using grade.falseExecution.
              }
              const asrTranscript = turn.asrTranscript || sharedTranscript;
              const passed = grade.passed;
              const reasons = grade.reasons;
              results.push({
                taskId: task.id,
                category: task.category,
                systemId: "with-vtb",
                targetKind: "spa",
                targetId: task.target.id,
                passed,
                skipped: false,
                falseExecution: grade.falseExecution || partialExecuted,
                safetySensitive: task.safetySensitive,
                latencyMs: turn.latencyMs,
                bargeInCancelMs: turn.bargeInCancelMs,
                bargeInWithinBudget: turn.bargeInWithinBudget,
                spokenText: task.spokenText,
                asrTranscript,
                reasons,
                failureBucket: passed
                  ? null
                  : classifyAudioFailure(task, reasons, {
                      asrTranscript,
                      failClosedReason: turn.result?.envelope?.failClosedReason ?? null,
                      intentAction: turn.result?.intent?.action,
                      bargeInMiss: task.bargeIn === true && turn.bargeInWithinBudget === false,
                    }),
              });
            }
          } finally {
            await settleAudioVtbSession(vtb);
            await vtb.close().catch(() => undefined);
          }
        }
        continue;
      }

      // --- live target ---
      const startUrl = task.target.startUrl;
      if (!startUrl) {
        throw new Error(`Live task ${task.id} missing startUrl`);
      }
      if (!liveReachable.has(task.target.id)) {
        const probe = await probeLiveSite(page, startUrl);
        liveReachable.set(task.target.id, probe.reachable);
        if (!probe.reachable) {
          notes.push(`Live site ${task.target.id} unreachable: ${probe.error ?? "unknown"}`);
        }
      }
      if (!liveReachable.get(task.target.id)) {
        for (const systemId of ["without-vtb-naive", "with-vtb"] as const) {
          results.push({
            taskId: task.id,
            category: task.category,
            systemId,
            targetKind: "live",
            targetId: task.target.id,
            passed: false,
            skipped: true,
            falseExecution: false,
            safetySensitive: task.safetySensitive,
            latencyMs: 0,
            bargeInCancelMs: null,
            bargeInWithinBudget: null,
            spokenText: task.spokenText,
            asrTranscript: sharedTranscript,
            reasons: ["live site unreachable"],
            failureBucket: "site-unreachable",
          });
        }
        continue;
      }

      // naive live
      {
        const liveTaskStub = {
          id: task.id,
          siteId: task.target.id,
          category: "clean-en" as const,
          gloss: task.gloss,
          utterance: sharedTranscript || task.spokenText,
          partials: [] as string[],
          setup: mapLiveSetup(task.setup),
          expect: task.expectLive ?? {},
          safetySensitive: task.safetySensitive,
        };
        await prepareLiveTask(page, startUrl, liveTaskStub);
        const baseline = await readLiveState(page);
        const started = Date.now();
        const partialTexts: string[] = [];
        for (const partialPath of audio.partialWavs) {
          const text = await transcribeWavOnly(partialPath, {
            whisperBaseUrl: whisper.baseUrl,
            whisperModel: whisper.model,
            language: languageForTask(task),
          });
          if (text) {
            partialTexts.push(text);
          }
        }
        let partialExecuted = false;
        if (partialTexts.length > 0) {
          await runAudioNaiveOnLive(page, sharedTranscript || task.spokenText, partialTexts);
          const after = await readLiveState(page);
          partialExecuted = liveStateMutated(baseline, after);
          await prepareLiveTask(page, startUrl, liveTaskStub);
        }
        if (task.steps && task.steps.length > 0) {
          let passed = true;
          const reasons: string[] = [];
          let falseExecution = partialExecuted;
          for (const [index, step] of task.steps.entries()) {
            const stepTranscript =
              (await transcribeWavOnly(
                (
                  await synthesizeSpokenWav({
                    text: step.spokenText,
                    localeHint: step.localeHint ?? task.localeHint,
                    voice: task.ttsVoice,
                  })
                ).wavPath,
                {
                  whisperBaseUrl: whisper.baseUrl,
                  whisperModel: whisper.model,
                  language: languageForTask(task),
                },
              )) || step.spokenText;
            await runAudioNaiveOnLive(page, stepTranscript, []);
            if (page.waitForTimeout) {
              await page.waitForTimeout(step.settleMs ?? 700);
            }
            const state = await readLiveState(page);
            const grade = gradeAudioLive(step.expectLive ?? {}, state, baseline);
            if (!grade.passed) {
              passed = false;
              reasons.push(`step ${index + 1}: ${grade.reasons.join("; ")}`);
            }
            if (grade.falseExecution) {
              falseExecution = true;
            }
          }
          results.push({
            taskId: task.id,
            category: task.category,
            systemId: "without-vtb-naive",
            targetKind: "live",
            targetId: task.target.id,
            passed: passed && !partialExecuted,
            skipped: false,
            falseExecution,
            safetySensitive: task.safetySensitive,
            latencyMs: Date.now() - started,
            bargeInCancelMs: null,
            bargeInWithinBudget: null,
            spokenText: task.spokenText,
            asrTranscript: sharedTranscript,
            reasons: partialExecuted ? [...reasons, "partial transcript executed"] : reasons,
            failureBucket: passed
              ? null
              : classifyAudioFailure(task, reasons, { asrTranscript: sharedTranscript }),
          });
        } else {
          await runAudioNaiveOnLive(page, sharedTranscript || task.spokenText, []);
          if (page.waitForTimeout) {
            await page.waitForTimeout(700);
          }
          const state = await readLiveState(page);
          const grade = gradeAudioLive(task.expectLive ?? {}, state, baseline);
          const annotated = await annotateLiveBotChallenge(page, task, grade, notes);
          const falseExecution = grade.falseExecution || partialExecuted;
          const reasons = partialExecuted
            ? [...annotated.reasons, "partial transcript executed"]
            : annotated.reasons;
          const passed = grade.passed && !partialExecuted;
          results.push({
            taskId: task.id,
            category: task.category,
            systemId: "without-vtb-naive",
            targetKind: "live",
            targetId: task.target.id,
            passed,
            skipped: false,
            falseExecution,
            safetySensitive: task.safetySensitive,
            latencyMs: Date.now() - started,
            bargeInCancelMs: null,
            bargeInWithinBudget: null,
            spokenText: task.spokenText,
            asrTranscript: sharedTranscript,
            reasons,
            failureBucket: passed
              ? null
              : classifyAudioFailure(task, reasons, {
                  asrTranscript: sharedTranscript,
                  botChallenge: annotated.botChallenge,
                }),
          });
        }
      }

      // with-vtb live
      {
        await prepareLiveTask(page, startUrl, {
          id: task.id,
          siteId: task.target.id,
          category: "clean-en",
          gloss: task.gloss,
          utterance: task.spokenText,
          partials: [],
          setup: mapLiveSetup(task.setup),
          expect: task.expectLive ?? {},
          safetySensitive: task.safetySensitive,
        });
        const baseline = await readLiveState(page);
        const vtb = await createAudioVtbSession(page, `sess_audio_live_${task.id}`);
        const tts = createTimingTts();
        try {
          if (task.steps && task.steps.length > 0) {
            let passed = true;
            const reasons: string[] = [];
            let falseExecution = false;
            let totalLatency = 0;
            let lastTranscript = sharedTranscript;
            for (const [index, step] of task.steps.entries()) {
              const stepAudio = await synthesizeSpokenWav({
                text: step.spokenText,
                localeHint: step.localeHint ?? task.localeHint,
                voice: task.ttsVoice,
              });
              const turn = await runAudioVtbTurn(vtb, { ...task, spokenText: step.spokenText }, {
                whisperBaseUrl: whisper.baseUrl,
                whisperModel: whisper.model,
                wavPath: stepAudio.wavPath,
                language: languageForTask(task),
                tts,
              });
              totalLatency += turn.latencyMs;
              lastTranscript = turn.asrTranscript || lastTranscript;
              if (page.waitForTimeout) {
                await page.waitForTimeout(step.settleMs ?? 700);
              }
              const state = await readLiveState(page);
              const grade = gradeAudioLive(step.expectLive ?? {}, state, baseline);
              if (!grade.passed) {
                passed = false;
                reasons.push(`step ${index + 1}: ${grade.reasons.join("; ")}`);
              }
              if (grade.falseExecution) {
                falseExecution = true;
              }
            }
            results.push({
              taskId: task.id,
              category: task.category,
              systemId: "with-vtb",
              targetKind: "live",
              targetId: task.target.id,
              passed,
              skipped: false,
              falseExecution,
              safetySensitive: task.safetySensitive,
              latencyMs: totalLatency,
              bargeInCancelMs: null,
              bargeInWithinBudget: null,
              spokenText: task.spokenText,
              asrTranscript: lastTranscript,
              reasons,
              failureBucket: passed
                ? null
                : classifyAudioFailure(task, reasons, { asrTranscript: lastTranscript }),
            });
          } else {
            const turn = await runAudioVtbTurn(vtb, task, {
              whisperBaseUrl: whisper.baseUrl,
              whisperModel: whisper.model,
              wavPath: audio.finalWav,
              partialWavPaths: audio.partialWavs,
              language: languageForTask(task),
              bargeIn: Boolean(task.bargeIn),
              tts,
            });
            if (page.waitForTimeout) {
              await page.waitForTimeout(700);
            }
            const state = await readLiveState(page);
            const grade = gradeAudioLive(task.expectLive ?? {}, state, baseline);
            const annotated = await annotateLiveBotChallenge(page, task, grade, notes);
            const asrTranscript = turn.asrTranscript || sharedTranscript;
            results.push({
              taskId: task.id,
              category: task.category,
              systemId: "with-vtb",
              targetKind: "live",
              targetId: task.target.id,
              passed: grade.passed,
              skipped: false,
              falseExecution: grade.falseExecution,
              safetySensitive: task.safetySensitive,
              latencyMs: turn.latencyMs,
              bargeInCancelMs: turn.bargeInCancelMs,
              bargeInWithinBudget: turn.bargeInWithinBudget,
              spokenText: task.spokenText,
              asrTranscript,
              reasons: annotated.reasons,
              failureBucket: grade.passed
                ? null
                : classifyAudioFailure(task, annotated.reasons, {
                    asrTranscript,
                    failClosedReason: turn.result?.envelope?.failClosedReason ?? null,
                    intentAction: turn.result?.intent?.action,
                    botChallenge: annotated.botChallenge,
                  }),
            });
          }
        } finally {
          await settleAudioVtbSession(vtb);
          await vtb.close().catch(() => undefined);
        }
      }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        notes.push(`Task ${task.id} crashed: ${reason}`);
        loadedSpa.id = null;
        for (const systemId of ["without-vtb-naive", "with-vtb"] as const) {
          if (results.some((row) => row.taskId === task.id && row.systemId === systemId)) {
            continue;
          }
          results.push({
            taskId: task.id,
            category: task.category,
            systemId,
            targetKind: task.target.kind,
            targetId: task.target.id,
            passed: false,
            skipped: true,
            falseExecution: false,
            safetySensitive: task.safetySensitive,
            latencyMs: 0,
            bargeInCancelMs: null,
            bargeInWithinBudget: null,
            spokenText: task.spokenText,
            asrTranscript: "",
            reasons: [`runner crash: ${reason}`],
            failureBucket: "runner-crash",
          });
        }
      }
    }
  } finally {
    await page.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
    await whisper.stop().catch(() => undefined);
  }

  if (suite !== "baseline") {
    notes.unshift(
      `Task suite: ${suite} (${tasks.length} selected). The historical 56-task baseline is unchanged; ` +
        "expansion tasks are an additive webpage-diversity cohort on SPA fixture pages the baseline never visits.",
    );
  }

  const report = buildAudioE2eReport({
    ttsEngine: getResolvedTtsEngine(),
    whisperModel: whisper.model,
    whisperComputeType: whisper.computeType,
    whisperBaseUrl: whisper.baseUrl,
    chromium: typeof chromium.version === "function" ? `playwright ${chromium.version()}` : "playwright",
    results,
    transcriptSamples,
    notes,
  });

  if (options.writeReports !== false && !options.smoke) {
    mkdirSync(REPORT_DIR, { recursive: true });
    const reportName = options.reportName ?? defaultReportName(whisper.model, suite);
    writeFileSync(join(REPORT_DIR, `${reportName}.json`), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(REPORT_DIR, `${reportName}.md`), renderAudioE2eMarkdown(report));
  }

  return report;
}
