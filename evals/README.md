# `@talonlabs/evals`

Maintained by Talon Labs Contributors.

Black-box evaluation and calibration harness. A candidate solver receives only protocol payloads (`VoiceInput`, `DOMSnapshot`, expected `IntentIR`) and returns a decision, selected element, confidence, and latency. The harness never imports matcher or adapter internals.

## Metrics

- Top-1 match accuracy overall and sliced by `en`, `zh`, `mixed`, and cross-lingual samples
- False-execution rate on negative and adversarial samples
- Expected Calibration Error (ECE) with a configurable equal-width bin count
- Simulated latency percentiles P50 and P95

A sample is top-1 correct when the solver decision matches the gold decision and, when a gold target exists, the selected element id matches that target.

## Baselines

- `createOracleBaselineSolver(dataset)` replays gold labels
- `createHeuristicBaselineSolver()` uses accessible-name overlap plus fail-closed rules for duplicates, missing targets, unexecutable elements, and high-risk confirmation
- `createMatcherSolver()` wraps the open-source `@talonlabs/matcher` `matchIntent` API as a black-box candidate solver

## CLI

```bash
npm -w @talonlabs/evals run eval:cold-start
npm -w @talonlabs/evals run eval:cold-start -- --seed 42 --samples 720 --format json --check-gates
npm -w @talonlabs/evals run eval:complex-dom
npm -w @talonlabs/evals run eval:complex-dom -- --seed 42 --samples 600 --format json --check-gates
npm -w @talonlabs/evals run eval:asr-stress
npm -w @talonlabs/evals run eval:asr-stress -- --seed 42 --samples 1000 --format json --check-gates
npm -w @talonlabs/evals run eval:asr-stress -- --safety-only
npm -w @talonlabs/evals run eval:e2e-runtime
npm -w @talonlabs/evals run eval:e2e-runtime -- --seed 42 --format json --check-gates
npm -w @talonlabs/evals run eval:benchmark-compare
npm -w @talonlabs/evals run eval:benchmark-compare -- --smoke
npm -w @talonlabs/evals run eval:benchmark-compare -- --limit 12
npm -w @talonlabs/evals run eval:spa-stress
npm -w @talonlabs/evals run eval:spa-stress -- --smoke
npm -w @talonlabs/evals run eval:spa-stress -- --workers 4
npm -w @talonlabs/evals run eval:live-web
npm -w @talonlabs/evals run eval:live-web -- --smoke
npm -w @talonlabs/evals run eval:live-web -- --workers 2
npm run eval:audio-e2e
npm run eval:audio-e2e -- --smoke
npm run eval:audio-e2e -- --limit 8
VTB_WHISPER_MODEL=base npm run eval:audio-e2e
npm run eval:audio-e2e -- --whisper-model small
npm -w @talonlabs/evals run eval:audio-e2e-model-compare
npm run eval:audio-e2e -- --suite expansion --whisper-model small
npm run eval:audio-e2e -- --list --suite expansion
```

`eval:audio-e2e` is an opt-in real-audio suite (Phases 15–16). It synthesizes spoken WAV via `edge-tts` (fallback `espeak-ng`), transcribes through a local OpenAI-compatible `faster-whisper` server (`evals/scripts/local-whisper-server.py`), feeds 16 kHz PCM into `WhisperHttpAsrProvider` + `@talonlabs/sdk` `createStream()`, and grades against headless Chromium. It is excluded from `npm test`, `npm run check`, and GitHub Actions CI. Generated audio is cached under `evals/.cache/audio-e2e/` (gitignored). Whisper defaults to `base` / `int8`; select models with `VTB_WHISPER_MODEL` / `--whisper-model` and `VTB_WHISPER_COMPUTE` / `--whisper-compute`. Per-model reports write to `evals/reports/audio-e2e-whisper-<model>.md`; `eval:audio-e2e-model-compare` builds the Phase 16 base-vs-small table in `evals/reports/audio-e2e-compare.md`. Phase 16 eval hygiene accepts `dialogAction` as bare label or `click:dialog:<label>`, and records live anti-bot/captcha interstitials as `bot-challenge` without silent passes.

Suite selection: `--suite baseline` (default) runs the historical 56-task real-audio suite unchanged. `--suite expansion` runs the additive 24-task webpage-diversity cohort in `src/audio-e2e/expansion-tasks.ts` (six SPA fixture archetypes the baseline never visits: travel booking, analytics dashboard, messaging inbox, developer docs/wiki, e-commerce returns, fintech payments) and writes `reports/audio-e2e-expansion-whisper-<model>.{md,json}`. `--suite all` runs both cohorts (80 tasks) and writes `reports/audio-e2e-all-whisper-<model>.{md,json}`.


Flags:

- `--seed` integer seed (default `42`)
- `--samples` labeled sample count (default `720` for cold-start, `600` for complex-DOM, `1000` for ASR stress)
- `--format` `markdown` or `json` (default `markdown`)
- `--check-gates` exit non-zero when any solver has `falseExecutionRate > 0`
- `--safety-only` ASR-stress flag that asserts `falseExecutionRate === 0` and P95 latency within budget without gating Top-1

The cold-start runner evaluates the oracle baseline, heuristic baseline, and real `@talonlabs/matcher`. Reports include overall and per-locale Top-1, negative-category breakdowns, false-execution rate, ECE, measured P50/P95 latency, and the `execute`/`confirm`/`reject` confusion matrix.

The complex-DOM runner uses the same solvers and flags. It reports per-scenario Top-1 for dynamic tables, modal occlusion, wizard steps, iframe/shadow boundaries, and hidden decoys, plus per-locale Top-1, false-execution rate, ECE, and P50/P95 latency. `--check-gates` fails when any solver has `falseExecutionRate > 0`.

The messy ASR runner uses the same solvers and flags with a default of 1,000 samples. It reports per-category Top-1 for punctuation noise, colloquial paraphrases, hesitation fillers, code-switching, and adversarial negatives, plus per-locale Top-1, false-execution rate, ECE, and P50/P95 latency. `--check-gates` fails when any solver has `falseExecutionRate > 0`. `--safety-only` keeps the same false-execution hard gate, adds a P95 latency budget, and does not fail on Top-1 so matcher accuracy work can proceed independently.

The multi-turn runtime smoothness runner (`eval:e2e-runtime`) drives the open-source stack end to end: mock ASR from `@talonlabs/voice-io`, an eval-local intent normalizer, `@talonlabs/matcher`, the `@talonlabs/core` runtime state machine, `@talonlabs/feedback` spoken prompts, and the `@talonlabs/adapter-spi` mock adapter. Journeys cover clean and noisy clicks, form fills, high-risk confirm and cancel, ambiguous duplicate names, adversarial missing targets, and multi-turn sessions. `--check-gates` requires journey pass rate >= 0.95, 100% safe high-risk confirm/cancel handling, 0% adversarial false execution, 0% ambiguous silent clicks, spoken feedback on every turn, and P95 turn latency within budget.

The head-to-head Chromium runner (`eval:benchmark-compare`) loads the 30-page corpus in `evals/datasets/web-corpus/` and executes 448 voice-to-browser tasks in real headless Playwright Chromium. It compares `without-vtb-naive`, `without-vtb-heuristic`, and `with-vtb` on executable command success, false execution, core versus held-out generalization, and P50/P95 latency. Full runs write [reports/benchmark-compare.md](./reports/benchmark-compare.md) and [reports/benchmark-compare.json](./reports/benchmark-compare.json). `--smoke` runs a short real-Chromium slice and fails unless with-vtb outperforms without-vtb-naive and keeps Streaming FER and High-Risk FER at 0%. `--limit <n>` remains a harness check. Playwright is an optional runtime import, matching the rest of the repository: install `playwright@1.66.1` and Chromium before running the full benchmark. The `browser-e2e` CI job runs the smoke gate after the live Chromium SDK tests.

The Phase 12A SPA stress runner (`eval:spa-stress`) loads 20 dynamic pages from `evals/datasets/spa-stress/` and executes 2,000+ natural-language paraphrase tasks in real headless Chromium. Pages use ARIA comboboxes, switches, checkboxes, tablists, foreground dialogs, open Shadow DOM widgets, contenteditable editors, dropdown menus, and async search rendering. The runner reuses the same three-system comparison, resets each page with `window.__resetSpa()`, and parallelizes across Playwright pages. Full runs write [reports/spa-stress-compare.md](./reports/spa-stress-compare.md) and [reports/spa-stress-compare.json](./reports/spa-stress-compare.json), including per-paraphrase and per-DOM-mechanic tables plus top with-vtb failure buckets for Phase 12B. `--smoke` runs a 60-task Chromium slice. `--workers <n>` overrides the default worker count.

The Phase 14A live-website runner (`eval:live-web`) is opt-in and is not part of offline CI. It probes 20 public production sites across Chinese web, ecommerce/forms/tables, and English docs/community groups, marks ~35% as held-out, and compares the same three systems on 200+ spoken tasks covering clean English, colloquial Chinese, code-switching, ASR noise, 3-5 step multi-turn chains, and safety/streaming holds. Full runs write [reports/live-web-compare.md](./reports/live-web-compare.md) and [reports/live-web-compare.json](./reports/live-web-compare.json), including core/held-out, per-domain, per-category, and honest with-vtb failure buckets. Unreachable sites are recorded without fabricated scores. `--smoke` runs a short clean-English slice. `--workers <n>` controls Playwright concurrency (default 2).

## Usage

```ts
import { generateColdStartDataset } from "../tools/synth-gen/src/index.ts";
import { createHeuristicBaselineSolver, runBlackBoxEval } from "@talonlabs/evals";

const dataset = generateColdStartDataset({ seed: 42 });
const report = await runBlackBoxEval({
  dataset,
  solver: createHeuristicBaselineSolver(),
  binCount: 10,
});
```
