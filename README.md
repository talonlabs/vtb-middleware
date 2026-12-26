# Voice-to-Browser Middleware

Voice-to-Browser is an SDK and middleware monorepo. It turns spoken commands into confidence-gated browser actions:

`voice in -> intent normalization -> confidence-gated element matching -> extensible browser adapters -> result feedback`

This repository is an SDK. It is not a hosted web application.

The public entrypoint is `@talonlabs/sdk`. `createVoiceBrowser()` wraps the open-source runtime, matcher, bilingual normalizer, confirmation gate, and adapter SPI behind one session API. Milestone M3 adds `createStream()` for partial ASR, final turns, and barge-in. Milestone M4 adds streaming `DeepgramAsrProvider` and `HttpTtsProvider` adapters, publish-ready `v0.1.0` metadata for the 10 public `@talonlabs/*` packages, and an isolated tarball consumer smoke test. Milestone M5 closes the Phase 11A Chromium benchmark gaps with general SDK, core, and matcher fixes. Milestone M6 starts with the Phase 12A complex SPA and paraphrase stress baseline. Milestones M8–M9 extend live-website and real-audio E2E coverage; Phase 15C keeps general matcher/self-correction upgrades for real-audio ASR drift while rejecting benchmark-overfit Whisper rewrites and silent `type` Enter commits. Phase 16 adds whisper-base vs whisper-small real-audio comparison, measurement hygiene for dialogAction / live captcha reporting, and draft [docs/RELEASE_NOTES_v0.1.0.md](./docs/RELEASE_NOTES_v0.1.0.md). Phase 17 rebrands the npm scope to `@talonlabs/*` under [`talonlabs/vtb-middleware`](https://github.com/talonlabs/vtb-middleware). See [CHANGELOG.md](./CHANGELOG.md) and [docs/RELEASE.md](./docs/RELEASE.md).

## Repository layout

This public repository contains the open-source SDK, adapters, evals, tools, examples, and tests. Packages under `packages/` only depend on other published `@talonlabs/*` contracts.

`npm run check:boundary` guards against accidental closed-source imports. The same check runs in `npm test` and `npm run check`.

## Workspace layout

```
packages/protocol                 Frozen contracts (schemaVersion 1.0.0)
packages/core                     Pipeline coordinator and VoiceBrowserRuntime
packages/sdk                      High-level createVoiceBrowser facade
packages/dom-extractor            Accessibility snapshot extraction
packages/matcher                  Confidence-gated bilingual matcher
packages/adapter-spi              BrowserAdapter SPI, mock, conformance suite
packages/adapter-playwright       Playwright BrowserAdapter
packages/adapter-agent-browser    Agent Browser BrowserAdapter
packages/adapter-cdp              CDP Direct BrowserAdapter
packages/voice-io                 Voice input and barge-in
packages/feedback                 Spoken and structured result feedback
tools/synth-gen                   Synthetic cold-start generator
evals                             Black-box evaluation harness
examples/quickstart               Runnable @talonlabs/sdk quickstart (mock by default)
examples/streaming-voice          Runnable streaming ASR/TTS createStream example
examples/e2e-runner               Local bilingual end-to-end runner
```

See [OWNERSHIP.md](./OWNERSHIP.md) for the Bot A-F directory matrix, [ARCHITECTURE.md](./ARCHITECTURE.md) for the pipeline, [ROADMAP.md](./ROADMAP.md) for phase gates, and [LICENSE](./LICENSE) for the MIT license.

## Requirements

- Node.js 20 or newer
- npm 10 or newer

## Local development

```bash
npm install
npm run typecheck
npm test
npm run check
```

Useful package commands:

```bash
npm run check:boundary
npm run check:language
npm run check:pack
npm run check:install-smoke
npm run export:schemas
npm run quickstart
```

`npm test` runs the import-boundary check, the English-only language check, protocol contract tests, adapter conformance tests, SDK tests, and the negative boundary fixture that proves closed-source imports are caught.

`npm run check:pack` builds every public `@talonlabs/*` package and inspects `npm pack --dry-run` output. Each tarball must include compiled JavaScript and declaration entrypoints, and it must not include closed-source files, tests, or temporary build clutter.

`npm run check:install-smoke` packs the public tarballs, installs them into a fresh Node ESM project outside this monorepo, and runs a plain `node` consumer. That consumer imports `@talonlabs/sdk` and `@talonlabs/voice-io`, then exercises `createVoiceBrowser()`, bilingual `speak()`, streaming partials and finals, provider constructors, and Delete cancel/confirm.

`@talonlabs/dom-extractor` remains private in v0.1.0 because no public adapter depends on it.

## Quickstart

```bash
npx tsx examples/quickstart/index.ts
```

The quickstart uses the mock adapter by default. See [examples/quickstart/README.md](./examples/quickstart/README.md) for Playwright, Agent Browser, and CDP switches.

```ts
import { createVoiceBrowser } from "@talonlabs/sdk";

const browser = await createVoiceBrowser();
await browser.speak("click Submit");
await browser.speak("\u70b9\u51fb\u63d0\u4ea4");
const pending = await browser.speak("click Delete");
await browser.cancel();

const stream = browser.createStream();
await stream.pushPartial("click");
await stream.pushPartial("click Submit");
await stream.pushFinal("click Submit");
await stream.close();
await browser.close();
```

Streaming providers can be attached directly:

```ts
import { DeepgramAsrProvider, HttpTtsProvider } from "@talonlabs/voice-io";

const live = browser.createStream({
  asr: new DeepgramAsrProvider({ apiKey: process.env.DEEPGRAM_API_KEY, language: "multi" }),
  tts: new HttpTtsProvider({ apiKey: process.env.OPENAI_API_KEY }),
});
```

See [examples/streaming-voice/README.md](./examples/streaming-voice/README.md) for the offline mock fallback.

Live Chromium coverage for `@talonlabs/sdk` lives in `tests/e2e/sdk-chromium.test.ts` and runs in the `browser-e2e` CI job against the `playwright` and `cdp` presets.

The head-to-head benchmark compares raw Playwright wiring against `@talonlabs/sdk` on a 30-page corpus and 448 executable tasks in real headless Chromium. Phase 11A measured with-vtb at 88.4% success (396/448) with 36.7% high-risk false execution. Phase 11B re-ran the same pages, tasks, and baselines after general product fixes: with-vtb success is 100.0% (448/448), held-out success is 100.0% (132/132), and high-risk FER is 0.0% (0/60). Naive and heuristic baselines stayed at 33.7% (151/448) and 62.5% (280/448). See [evals/reports/benchmark-compare.md](./evals/reports/benchmark-compare.md) for the measured comparison and [CHANGELOG.md](./CHANGELOG.md) for the Phase 11A to Phase 11B delta.

## Contracts

All public payloads carry `schemaVersion: "1.0.0"`. Runtime validation lives in `@talonlabs/protocol`. JSON Schema documents are committed under `packages/protocol/schemas/`.

Bilingual English and Chinese support, including code-switching, is part of v1. Schemas represent `en`, `zh`, and `mixed` locales, raw versus normalized text, and cross-lingual match metadata.

## Adapters

`@talonlabs/adapter-spi` defines `BrowserAdapter`, capability declarations, a standardized error taxonomy, an in-memory mock adapter, and `runAdapterConformanceSuite`.

Built-in production adapters:

- `@talonlabs/adapter-playwright` drives Playwright pages and contexts
- `@talonlabs/adapter-agent-browser` bridges the Agent Browser CLI
- `@talonlabs/adapter-cdp` speaks Chrome DevTools Protocol directly

`@talonlabs/sdk` selects these adapters by preset (`mock`, `playwright`, `agent-browser`, `cdp`) or accepts a custom `BrowserAdapter`. Later adapters such as Chrome Extension, Stagehand, and Browser Use plug in through the same SPI.

## Safety

High-risk intents take the confirmation path and never execute silently. Duplicate accessible names fail closed. Barge-in abort is propagated as an `AbortSignal` into the adapter. `@talonlabs/sdk` exposes `confirm()`, `cancel()`, `abort()`, `createStream()`, and `close()` for those flows. Partial ASR never executes browser actions.
