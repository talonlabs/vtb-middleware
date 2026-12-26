# Voice-to-Browser Middleware v0.1.0 — Release Notes

Developer-facing notes for the first public `@talonlabs/*` SDK release. This document is neutral and honest: it summarizes architecture, measured milestones, Phase 16 Whisper model comparison, and known limitations. It does not claim production hosting or a managed cloud service.

## What this is

Voice-to-Browser is an SDK/middleware monorepo:

`voice in -> intent normalization -> confidence-gated element matching -> extensible browser adapters -> result feedback`

The public entrypoint is `@talonlabs/sdk` (`createVoiceBrowser()`, `createStream()`). Adapters cover Playwright, Agent Browser, and CDP. Streaming ASR/TTS providers live in `@talonlabs/voice-io` (including `WhisperHttpAsrProvider` for local or OpenAI-compatible Whisper HTTP endpoints).

Open-source packages under `packages/` never import closed-source modules. External closed-source services may import `@talonlabs/protocol` only.

## Public packages (v0.1.0)

Publishable packages (MIT, `publishConfig.access: "public"`):

1. `@talonlabs/protocol`
2. `@talonlabs/adapter-spi`
3. `@talonlabs/voice-io`
4. `@talonlabs/feedback`
5. `@talonlabs/matcher`
6. `@talonlabs/core`
7. `@talonlabs/adapter-playwright`
8. `@talonlabs/adapter-agent-browser`
9. `@talonlabs/adapter-cdp`
10. `@talonlabs/sdk`

`@talonlabs/dom-extractor` remains private in v0.1.0. See [RELEASE.md](./RELEASE.md) for the topological publish order and verification checklist. Repository metadata and the npm scope use the neutral GitHub organization [`talonlabs`](https://github.com/talonlabs/vtb-middleware).

## Architecture highlights

- Frozen protocol contracts (`schemaVersion 1.0.0`) in `@talonlabs/protocol`
- Confidence-gated bilingual matcher with fail-closed duplicate-name and high-risk confirmation policy
- Streaming turns with partial ASR, finals, and barge-in abort under a 150 ms cancel budget
- Adapter SPI so browser automation backends stay swappable
- Spoken + structured feedback after each turn

See [ARCHITECTURE.md](../ARCHITECTURE.md) and [CHANGELOG.md](../CHANGELOG.md) for the full pipeline and milestone history.

## Measured results (honest)

Numbers below are from committed eval reports on the same corpora unless noted. Opt-in evals (`eval:live-web`, `eval:audio-e2e`) are excluded from default CI.

### M5 — Chromium benchmark (Phase 11)

- with-vtb: **100.0%** success / **0.0%** FER on the 448-task headless Chromium benchmark
- Report: `evals/reports/benchmark-compare.md`

### M6 — SPA stress (Phase 12)

- with-vtb: **99.9%** success / **0.0%** FER on the 2,760-task complex SPA stress suite
- Report: `evals/reports/spa-stress-compare.md`

### M8 — Live websites (Phase 14)

- Phase 14B with-vtb: **97.5%** (199/204) on 20 reachable production sites, FER **0.0%**
- Beats without-vtb-naive (65.7%) and without-vtb-heuristic (78.9%) overall
- Report: `evals/reports/live-web-compare.md`

### M9 — Real audio E2E (Phase 15)

Phase 15 used edge-tts + local faster-whisper `base` int8 on 56 tasks:

| Phase | with-vtb success | FER | Barge-in P50/P95 |
| --- | --- | --- | --- |
| 15A baseline | 50.0% (28/56) | 0.0% | ~942 / 1066 ms |
| 15B product hardening | 87.5% (49/56) | 0.0% | **65 / 66 ms** |
| 15C polish (no overfit) | 82.1% (46/56) | 0.0% | **65 / 66 ms** |

Phase 15C intentionally removed task-specific Whisper rewrites and silent `type` Enter submits. Success dropped from the pre-cleanup peak so the product stays general.

### Phase 16 — whisper-small comparison + measurement hygiene

Phase 16 is eval/report hygiene plus a dual-model real-audio comparison on the **same cached TTS clips**:

- Measurement-only: `dialogAction` accepts the bare button label **or** `click:dialog:<label>` (SPA pages record the prefixed form).
- Live external sites: anti-bot / DataDome / Cloudflare captcha interstitials after navigation (for example GitHub `/signup`) are recorded as `bot-challenge` — never silently passed.
- Model selection: `VTB_WHISPER_MODEL=small` or `npm run eval:audio-e2e -- --whisper-model small` (default remains `base`).

Headline comparison from `evals/reports/audio-e2e-compare.md`:

| Metric | whisper-base (int8) | whisper-small (int8) |
| --- | --- | --- |
| with-vtb success | **83.9% (47/56)** | **91.1% (51/56)** |
| without-vtb-naive success | 25.0% (14/56) | 30.4% (17/56) |
| FER | **0.0% (0/8)** | **0.0% (0/8)** |
| Barge-in P50 / P95 | **65 / 66 ms** | **65 / 66 ms** |

Per-model detail: `evals/reports/audio-e2e-whisper-base.md`, `evals/reports/audio-e2e-whisper-small.md`. Cross-model table: `evals/reports/audio-e2e-compare.md`.

**What whisper-small fixes:** six ASR-bound misses disappear (`zh-spa-type-query`, `zh-spa-shop-open-cart`, `cs-spa-click-open-invite`, `cs-spa-type-mixed`, `cs-spa-shop-copper`, `hes-en-um-click`) — Chinese and code-switched SPA turns where `base` transcript drift blocked matching.

**What remains (genuine gaps, not measurement bugs):**
- `clean-en-github-signup` — live anti-bot/captcha interstitial after `/signup` (`bot-challenge`; not a silent pass)
- `cs-todo-add` / `chain-todo-add-complete` — TodoMVC Buy-milk grounding / live DOM progression
- Two whisper-small-only flips (`barge-spa-type`, `hes-en-correction-type`) show residual ASR/repair sensitivity even on the larger model

Phase 16 also fixed two measurement-only `dialogAction` string mismatches (`chain-spa-open-confirm`, `chain-spa-shop-cart`) that previously looked like product misses under `whisper-base`.

## Known limitations

- Real-audio Chinese / code-switched ASR drift still dominates some SPA and live misses on `whisper-base`; `whisper-small` helps but does not eliminate all lexical drift.
- Live websites can present anti-bot captchas; the harness records them transparently and does not fabricate success.
- High-risk destructive actions still require explicit confirmation; that is intentional fail-closed policy, not a bug.
- `@talonlabs/dom-extractor` is not published; public adapters extract snapshots themselves.
- Opt-in evals need Playwright Chromium, ffmpeg, and (for audio-e2e) Python `faster-whisper` + `edge-tts`.
- Package repository URLs and the npm scope are `@talonlabs/*` under [`talonlabs/vtb-middleware`](https://github.com/talonlabs/vtb-middleware). Do not run `npm publish` from CI or unattended agents.

## Verification before publish

Follow [RELEASE.md](./RELEASE.md). At minimum:

```bash
npm ci
npm run check
npm run check:install-smoke
npm run test:e2e:browser
npm run eval:spa-stress
npm run eval:benchmark-compare
VTB_WHISPER_MODEL=base npm run eval:audio-e2e
VTB_WHISPER_MODEL=small npm run eval:audio-e2e -- --whisper-model small
npm -w @talonlabs/evals run eval:audio-e2e-model-compare
```

A human maintainer publishes only after every checklist item is green.
