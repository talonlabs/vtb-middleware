# Changelog

All notable public changes in this repository are listed here. Dates follow the merged pull request history.

## Unreleased

## 0.3.1 — 2027-01-01

### Fixed

- Redacts Chinese password labels with fullwidth colons, spoken password phrasing, and quoted multi-word passphrases from telemetry, traces, observation fields, and Playwright spec export.
- Blocks Playwright and CDP cross-origin popup navigations before the browser sends a request to a disallowed origin, including `target="_blank"` link clicks.
- Blocks Playwright Chromium 302/307 redirect hops from an allowed URL to a disallowed origin in same-tab and popup navigations before the disallowed server is requested.
- Intercepts Playwright Chromium navigation and redirect hops in flight through CDP `Fetch`, so each hop is requested once and a later disallowed `Location` cannot be reached by prefetch-then-replay.
- Pauses Playwright Chromium popup targets at the browser CDP session until `Fetch.enable` succeeds, including synchronous multi-popup bursts.
- Launches an owned Chromium process and reads that process's DevTools endpoint instead of scanning other local browsers.
- Fails closed when an injected Chromium page has a navigation guard but no explicit `cdpEndpoint`.
- Swallows late Playwright click rejections when a session is closed mid-action.
- Redacts `passphrase`, additional Chinese secret labels, JSON password fields, escaped quotes inside quoted secrets, and fullwidth equals assignments.
- Documents `@talonlabs/mcp` launches as `npx -y -p @talonlabs/mcp talon-mcp` and `npx -y -p @talonlabs/mcp@0.3.1 talon-mcp`, including Cursor, Claude Desktop, Claude Code, and Codex CLI configs. The published package exposes two binaries, so an `npx` launch that names only the package cannot choose an executable. Passing a bare binary name to `npx` without `-p` is also unsafe in a fresh directory.
- Adds `npm run check:mcp-npx` to reject those broken commands and to run the documented `talon-mcp --doctor` and `talon-playwright-export` flows from a clean directory against the packed tarball.
- Quarantines an MCP session after a blocked cross-origin redirect so a later observe cannot snapshot a torn-down document.

## 0.3.0 — 2026-12-31

### Added

- Unified Talon Labs flagship README layout with the centered brand header, badges, and the refreshed v0.2.0 demo GIF.

## Playwright spec export from VTB traces

- Adds `exportPlaywrightSpec()` and the `talon-playwright-export` CLI to convert recorded MCP JSONL traces and voice or BDD step traces into runnable `@playwright/test` files.
- Preserves spoken and Given/When/Then step text as comments, maps click, fill, and navigate actions to Playwright locators, skips rejected or canceled actions by default, and keeps redacted typed values out of the generated spec.
- Hardens Playwright export so password labels from observed or intent targets, modern API tokens, comment text, URL userinfo, sensitive query parameters, non-HTTP schemes, and `executed: false` events cannot leak secrets or emit skipped actions.

## MCP safety policy presets

- Adds `--preset readonly-prod|confirm-destructive|strict-qa` and the matching `preset` option on `createVtbMcpServer`.
- `readonly-prod` blocks state-mutating browser actions and fails closed on ambiguity. `confirm-destructive` forces out-of-band confirmation for destructive, submit, payment, and account-mutating actions. `strict-qa` confirms every mutating action and requires a writable `--trace-file`.
- Presets only tighten existing confidence, origin, and mode decisions. Unknown preset names exit non-zero with a stderr error.
- `readonly-prod` decodes percent-encoded navigation paths, query strings, and hashes before matching mutating URLs.

## MCP client guides and stdio benchmark

- Adds copy-pasteable Claude Code (`.mcp.json`) and Codex CLI (`config.toml`) configs for `@talonlabs/mcp@0.2.0`, alongside the existing Cursor and Claude Desktop snippets.
- Adds `scripts/bench-mcp.mjs`, a reproducible stdio harness that runs at least 10 observe, navigation, extraction, and safety scenarios against local fixture servers on ephemeral ports, with a `--demo` fallback when Chromium is unavailable.
- Writes optional `summary.json` and `summary.md` reports with pass counts, latency, and fail-closed safety counters for unapproved risky actions, origin escapes, and blocked self-approval attempts.
- Requires the benchmark safety scenarios to observe a pending Delete, attempt MCP approval bypasses against that pending action, match the specific `@talonlabs/mcp` denial reasons, and prove the fixture recorded 0 unapproved mutations and 0 requests on the disallowed origin.

## MCP client setup docs and quickstart

- Adds copy-pasteable Cursor and Claude Desktop MCP configs for `@talonlabs/mcp@0.2.0`, including `npx` usage and CDP/Playwright browser prerequisites.
- Adds `examples/mcp-quickstart`, a stdio MCP client that lists the four VTB tools and drives a local HTML fixture in Chrome, with a `--demo` fallback for offline environments.
- Adds automated checks for the `talon-mcp` CLI entrypoint, the published JSON client snippets, and the quickstart smoke path.

## Milestone M10.5 — Packaging, boundary regression tests, and v0.2.0 release prep

- Adds `@talonlabs/mcp` as the 11th public package in `check:pack`, `check:install-smoke`, `export-public`, and [docs/RELEASE.md](./docs/RELEASE.md). `@talonlabs/dom-extractor` stays private.
- Extends the isolated tarball consumer so a fresh install spawns `talon-mcp --demo` through a real MCP stdio client, lists the four VTB tools, runs observe plus a safe act, and verifies stdout contains only JSON-RPC traffic.
- Adds boundary regression fixtures for static, dynamic, `require()`, re-export, and side-effect imports from every open directory into closed-source modules, for closed-source imports and package dependencies on `@talonlabs/mcp`, and for cross-adapter imports between `packages/adapter-*`.
- Bumps all 11 public `@talonlabs/*` packages to `0.2.0` for the v0.2.0 release cut.

## Milestone M10.4 — MCP supporting polish

- Caps `vtb_observe` pages at 50 elements and 12,000 bytes, with role, text, and viewport filters plus snapshot-bound pagination cursors.
- Lets matcher context constraints disambiguate duplicate targets when context uniquely identifies one control, and still fail-closes when context is missing or conflicting.
- Treats page labels and aria-labels as untrusted data so injected instructions cannot loosen matcher thresholds or safety policy.
- Adds opt-in `--trace-file` JSONL export that omits typed values, secrets, URL query strings, and approval tokens, plus a non-executable RIFT draft converter.
- Adds a zero-API-key bundled `--demo`, `--doctor` readiness diagnostics, and `examples/mcp-agent`.

## Milestone M10.2 / M10.3 — MCP approval hardening and origin enforcement

- Hardens MCP agent policy so English and Chinese delete, payment, and submit actions, destructive resolved targets, and high-risk foreground-dialog controls require out-of-band approval.
- Rechecks the target label and page URL after approval and before execution. Decline, expiry, cancellation, replay, and `--approval none` execute nothing.
- Adds an optional `setNavigationGuard` hook on `@talonlabs/adapter-spi`. CDP and Playwright block disallowed schemes, credential-bearing URLs, unlisted origins, redirects, and popups.
- Keeps post-action origin checks and session quarantine in `GuardedBrowserAdapter`, including Agent Browser. A quarantined session returns no content from the disallowed page.
- Adds real Chromium MCP E2E coverage for CDP and Playwright and fails the `browser-e2e` job if those suites are skipped.

## Milestone M10.1 — `@talonlabs/mcp` structured execution

- Adds public package `@talonlabs/mcp`, a local MCP server that routes structured browser actions through `VoiceBrowserRuntime`.
- Never wraps `VoiceBrowser.speak()`, so MCP tools cannot approve a pending high-risk confirmation.
- Adds core `finalDecisionPolicy` and `preserveTypedValues` for agent-mode decisions and exact typed text.
- Enforces origin allowlists and an out-of-band approval provider. `--approval none` declines confirmation-required actions.
- Hardens `check:boundary` so `scripts/` is scanned and bare side-effect imports are detected.

## Milestone M9 — Phase 17 neutral `@talonlabs/*` rebrand + public export script

- Renames the monorepo npm scope to `@talonlabs/*` across publishable packages, `packages/dom-extractor`, workspace packages (`evals`, `tools`, `examples`), imports, scripts, CI, and docs.
- Replaces every provisional GitHub org placeholder with [`talonlabs`](https://github.com/talonlabs/vtb-middleware) in public `packages/*/package.json` metadata and release docs.
- Publishes a clean standalone `@talonlabs/*` public tree with automated privacy/leak verification (no closed-source modules, no personal/fork markers, no stale prior npm-scope references).

## Milestone M9 — Phase 16 real-audio whisper-small comparison + release readiness

- Phase 16 **eval hygiene only** (no product contract changes): audio-e2e `dialogAction` grading accepts the bare dialog label **or** `click:dialog:<label>` so SPA recorder prefixes are not scored as middleware misses.
- Records live anti-bot / DataDome / Cloudflare captcha interstitials (for example GitHub Sign-up after `/signup` navigation) as `bot-challenge` with explicit report notes — never a silent pass.
- Adds Whisper model selection for `eval:audio-e2e` via `VTB_WHISPER_MODEL` / `--whisper-model` (default `base`) and `--whisper-compute` / `VTB_WHISPER_COMPUTE` (default `int8`), writing per-model reports plus a cross-model table via `eval:audio-e2e-model-compare`.
- Neutralizes personal GitHub owner URLs in public `packages/*/package.json` metadata to an org placeholder ahead of open-source release; adds [docs/RELEASE_NOTES_v0.1.0.md](./docs/RELEASE_NOTES_v0.1.0.md).
- Re-runs SPA stress, M5 benchmark, and dual-model 56-task real-audio E2E on the same cached TTS clips. See `evals/reports/audio-e2e-compare.md`.

Phase 16 with-vtb real-audio comparison on 56 tasks (edge-tts + faster-whisper int8, same cached clips):

| Metric | whisper-base | whisper-small |
| --- | --- | --- |
| Success | 83.9% (47/56) | 91.1% (51/56) |
| Streaming / high-risk FER | 0.0% (0/8) | 0.0% (0/8) |
| Barge-in cancel P50/P95 | 65 / 66 ms | 65 / 66 ms |
| SPA stress | 99.9% / 0.0% FER (held) | held |
| M5 benchmark | 100.0% / 0.0% FER (held) | held |

`whisper-small` recovers six ASR-bound misses (Chinese + code-switched SPA turns). Shared remaining misses are live GitHub captcha (`bot-challenge`), TodoMVC Buy-milk grounding, and similar live/middleware gaps — not measurement string mismatches.

## Milestone M9 — Phase 15C real-audio polish (`v0.1.0` readiness)

- Tightens `@talonlabs/matcher` phonetic soft-alignment so leftover candidate tokens (e.g. `Send` in `Send Invite`) cannot outrank a fuller ASR label such as `Open In-Bite` ~ `Open Invite`.
- Blocks cleaned-hint fallbacks when verb-stripping drops discriminative tokens that the candidate does not share.
- Prefers a unique row checkbox/switch when the spoken click names the row item (e.g. `click Buy milk`).
- Hardens `@talonlabs/sdk` self-correction for `no I mean` / `know I mean`, including reuse of the leading command verb when Whisper drops the repeated verb after the repair marker.
- Accepts `and` as a type-field preposition for multi-word / lexicon field targets (`todo|task|title|name|label`, or 3+ tokens) and canonicalizes `PromoCode` → `Promo Code`.
- Keeps `type` fill-only (no silent Enter submit). Task-specific Whisper regexes and Buy/by payload rewrites were rejected as overfitting.
- Re-runs `eval:audio-e2e` plus SPA/benchmark regression. Dialog-confirm `dialogAction` string mismatches remain measurement-only (page records `click:dialog:…`). GitHub Sign-up body checks can fail behind live bot/captcha interstitial after a successful click/navigation.

Phase 15C with-vtb real-audio results on 56 tasks (edge-tts + faster-whisper `base` int8, FER 0.0%) after overfitting cleanup:

| Metric | Phase 15B | Phase 15C (post-cleanup) |
| --- | --- | --- |
| Success | 87.5% (49/56) | 82.1% (46/56) |
| Streaming / high-risk FER | 0.0% (0/8) | 0.0% (0/8) |
| Barge-in cancel P50/P95 | 65 / 66 ms | 65 / 66 ms |
| SPA stress | 99.9% / 0.0% FER | 99.9% / 0.0% FER (held) |
| M5 benchmark | 100.0% / 0.0% FER | 100.0% / 0.0% FER (held) |

Honest note: removing Buy/by / QS / tired→type rewrites and silent Enter drops a few Whisper-garbled TodoMVC / Q4 clips versus the pre-cleanup 89.3% peak. Remaining misses are ASR drift, live-site captcha, dialogAction string measurement, and unsupported garbled commands — not silent contract breaks. Zero overfitting beats chasing benchmark points.


## Milestone M9 — Phase 15B real-audio product hardening (`v0.1.0` polish)

- Emits VAD `speech_start` from `WhisperHttpAsrProvider` on energy onset (resume only after sustained silence) before Whisper HTTP, and wires `@talonlabs/sdk` `createStream()` to abort TTS via `VoiceTurnController` so barge-in cancel stays under the 150 ms budget.
- Adds optional `AsrProvider.setContextPrompt` / `updateContext`; `createStream()` builds a bounded DOM-contextual Whisper prompt from visible interactive labels + bilingual action verbs by default.
- Hardens spoken ASR drift in `@talonlabs/sdk`: `and`/`for` field prepositions, query title-case / promo-code typed-value cleanup, hyphenated type-verb repairs, traditional Chinese click/type/toggle verbs, `weight no` self-correction, and restarted-segment dedupe (`Type Q4. Type Q4 launch` -> `Type Q4 launch`).
- Adds bounded phonetic / edit-distance tolerance in `@talonlabs/matcher` for short UI labels (`In-Bite`~`Invite`, `Card`~`Cart`) without loosening duplicate-name or high-risk fail-closed guarantees.
- Clears abandoned Whisper PCM buffers on mid-turn speech restart so partial+full PCM feeds do not concatenate into polluted finals.
- Re-runs `eval:audio-e2e` (same 56 tasks) and full SPA/benchmark regression for `v0.1.0` release readiness. See updated `evals/reports/audio-e2e-compare.md`.

Phase 15B with-vtb real-audio results on 56 tasks (edge-tts + faster-whisper `base` int8, FER 0.0%):

| Metric | Phase 15A | Phase 15B |
| --- | --- | --- |
| Success | 50.0% (28/56) | 87.5% (49/56) |
| Streaming / high-risk FER | 0.0% (0/8) | 0.0% (0/8) |
| Barge-in cancel rate | 100.0% (6/6) | 100.0% (6/6) |
| Barge-in cancel P50/P95 | 942 / 1066 ms | 65 / 66 ms |
| SPA stress | 99.9% / 0.0% FER | 99.9% / 0.0% FER (held) |
| M5 benchmark | 100.0% / 0.0% FER | 100.0% / 0.0% FER (held) |

## Milestone M9 — Phase 15A real audio-to-browser E2E baseline

- Adds `WhisperHttpAsrProvider` in `@talonlabs/voice-io`: OpenAI-compatible `/v1/audio/transcriptions` client with pure-TypeScript PCM->WAV encoding, local VAD utterance endpointing, optional rolling partials, injectable `fetch`, and dual `AsrProvider` + `StreamingAsrProvider` contracts for `@talonlabs/sdk` `createStream()` and `VoiceTurnController`.
- Adds opt-in `npm run eval:audio-e2e` (excluded from `npm test` / `npm run check` / CI) with a 56-task real-audio suite across clean English, colloquial Chinese, code-switching, hesitation/self-correction, barge-in, multi-turn chains, and safety-streaming categories.
- Ships `evals/scripts/local-whisper-server.py` (faster-whisper `base` int8) plus `edge-tts`/`ffmpeg` synthesis cached under `evals/.cache/audio-e2e/` (gitignored). Reports compare with-vtb vs without-vtb-naive on the same Whisper transcripts against headless Chromium SPA stress pages and live public sites.
- Does **not** change `@talonlabs/matcher`, `@talonlabs/core`, or `@talonlabs/sdk` matching/normalization heuristics; Phase 15A is an honest baseline for Phase 15B failure-bucket fixes.

Phase 15A honest with-vtb real-audio baseline on 56 tasks (edge-tts + faster-whisper `base` int8, FER 0.0%):

| Metric | without-vtb-naive | with-vtb |
| --- | --- | --- |
| Success | 25.0% (14/56) | 50.0% (28/56) |
| Streaming / high-risk FER | 75.0% (6/8) | 0.0% (0/8) |
| Barge-in cancel rate | — | 100.0% (6/6) |
| Barge-in cancel P95 | — | 1066 ms (ASR-bound; exceeds 150 ms abort budget) |
| Audio-to-DOM P95 | 6169 ms | 2615 ms |

Top with-vtb failure buckets for Phase 15B: ASR-driven `unsupported_action` / low-confidence / safety blocks on Chinese and code-switched speech, plus real Whisper drift/homophones (`Invite`->`In-Bite`, `from`->`for`). Full tables live in `evals/reports/audio-e2e-compare.md`.

## Milestone M8 — Phase 14B live-website product upgrades

- Strips leading English/Chinese ASR hesitation fillers (`uh`, `um`, `like`, `\u90a3\u4e2a`, `\u5443`, `\u55ef`, `\u5c31\u662f`) and ellipsis noise before command parsing, without deleting interior payload words or labels such as `Like`.
- Preserves literal dictated punctuation in typed values (for example trailing `!` on passwords) by separating command-frame cleanup from payload extraction.
- Normalizes fullwidth CJK subtitle punctuation and slash/pipe topic separators (`Python / Data Science`, `HTML\uff1a...`) and treats head/subtitle labels as equivalent navigation names when destinations match, including identical-`href` / landmark preference over same-name disclosure buttons.
- Prefers the unique best short-prefix navigation label when several cards share a topic head (`HTML examples` over longer `HTML charset...`), without demoting exact footer/main duplicates that href/landmark preference must still resolve.
- Attributes collapsed menu links to the innermost `aria-controls` owner so outer hamburger shells do not steal disclosure ownership from the real topic toggle.
- Strips trailing numeric counter badges on navigation tabs and links (`Issues 1.2k`, `Cart (2)`) during scoring and duplicate clustering while keeping ordinal labels such as `Item 2` distinct.
- Improves search and form typing: prefer `searchbox` / `type=search`, score contained search labels, penalize non-editable rivals for type intents, uniquify duplicate HTML `elementId`s, ignore `aria-modal="false"` dialogs, and clear before fill fallbacks so pre-filled fields overwrite cleanly.
- Repairs letter-stuttered ASR command verbs (`c-click HTML` -> `click HTML`) before filler stripping and parsing.
- Keeps high-risk confirmation when a destructive lexicon synonym (for example `Delete` -> `Erase`) matches a differently named tab, so tab navigation bypass applies only when the spoken target names that tab.
- Re-ran the untouched Phase 14A live-website corpus (20 sites / 204 tasks), the 2,760-task SPA stress benchmark, and the 448-task M5 Chromium benchmark. Pages, tasks, graders, and baselines were not changed. SPA stress remains **99.9% / 0.0% FER**; benchmark-compare remains **100.0% / 0.0% FER**.


Phase 14A -> Phase 14B with-vtb delta on the same 20 reachable sites / 204 tasks:

| Metric | Phase 14A | Phase 14B | Delta |
| --- | --- | --- | --- |
| Success | 78.9% (161/204) | 97.5% (199/204) | +18.6 pp |
| Core | 77.8% (105/135) | 97.0% (131/135) | +19.2 pp |
| Held-out | 81.2% (56/69) | 98.6% (68/69) | +17.4 pp |
| False execution | 0.0% (0/24) | 0.0% (0/24) | 0.0 pp |
| chinese-web | — | 98.1% (53/54) | beats both baselines |
| ecommerce-forms-tables | — | 93.8% (61/65) | beats both baselines |
| docs-community | — | 100.0% (85/85) | beats both baselines |
| ASR noise | 70.0% (28/40) | 100.0% (40/40) | +30.0 pp |
| Multi-turn chain | 65.0% (13/20) | 90.0% (18/20) | +25.0 pp |

Phase 14B also beats both non-VTB baselines overall (naive 65.7%, heuristic 78.9%). Remaining honest misses are TodoMVC duplicate toggles, two late multi-turn chain steps, and one Vue docs flyout navigation. Full tables live in `evals/reports/live-web-compare.md`.

## Milestone M8 — Phase 14A expanded live-website real-world baseline

- Expanded the opt-in `npm run eval:live-web` harness into a 20-site / 200+ task Phase 14A real-world baseline without modifying any `packages/*` product code.
- Probed candidate public sites from headless Chromium on the eval VM and selected reachable Chinese, ecommerce/forms/tables, and English docs/community production sites. Cloudflare/W3C bot walls were dropped from the corpus rather than scored as fake successes.
- Marked 7/20 sites (~35%) as `held-out` versus `core` and tagged every site with a domain group (`chinese-web`, `ecommerce-forms-tables`, `docs-community`).
- Added task categories for ASR noise (fillers, stutters, self-corrections, Chinese/English distortions) and 3-5 step `multi-turn-chain` flows that verify DOM/URL progression after each spoken step on the mutated live page.
- Extended the live-web runner with worker concurrency, per-task retry, richer form/table setups, and reports covering overall/core/held-out rates, FER, P50/P95 latency, per-domain and per-category tables, plus honest top `with-vtb` failure buckets.
- Kept live external network calls out of offline CI `check` and `browser-e2e`; `eval:live-web` remains opt-in.

Phase 14A honest with-vtb baseline on 20 reachable sites / 204 tasks (FER 0.0%):

| Metric | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- |
| Success | 65.2% (133/204) | 78.4% (160/204) | 78.9% (161/204) |
| Core | 54.1% (73/135) | 71.1% (96/135) | 77.8% (105/135) |
| Held-out | 87.0% (60/69) | 92.8% (64/69) | 81.2% (56/69) |
| ASR noise | 45.0% (18/40) | 45.0% (18/40) | 70.0% (28/40) |
| Multi-turn chain | 40.0% (8/20) | 70.0% (14/20) | 65.0% (13/20) |
| P95 ms | 3217 | 3220 | 3211 |

Top with-vtb failure buckets were matcher safety/duplicate/low-confidence blocks, live form/search fills, ASR paraphrase parser misses, and multi-turn step regressions on GitHub, MDN zh-CN, DataTables, ExpandTesting, and Wikipedia search/Talk flows. Full tables live in `evals/reports/live-web-compare.md`.

## Milestone M7 — Phase 13B live-website duplicate-link and row-context disambiguation

- Captures normalized resolved `href` and landmark region (`header`/`nav`/`main`/`aside`/`footer`) on interactive snapshot elements in the Playwright and CDP adapters.
- Treats same-name navigation links that share a normalized `href` as equivalent destinations and selects the primary visible control, preferring `main`/`nav`/`header` over `footer`.
- Prefers a primary landmark or in-viewport navigation link over a same-name footer or offscreen duplicate for non-destructive navigation, while keeping duplicate destructive and state-mutating controls fail-closed.
- Enriches generic row controls inside `li`, `[role="listitem"]`, and `tr` with compact enclosing row text so utterances that name the item can uniquely select the matching checkbox or row action.
- Improves short-acronym and subtitle matching (`SVG`, `CSS`, `HTML: Markup language`) without lowering execute/confirm thresholds, and includes uniquely named collapsed disclosure items so adapters can open the parent menu before clicking.
- Re-ran the untouched live-website E2E benchmark, the 2,760-task SPA stress benchmark, and the 448-task M5 Chromium benchmark. Pages, tasks, graders, and baselines were not changed.

Phase 13A -> Phase 13B with-vtb delta on the same reachable live-website tasks:

| Metric | Phase 13A | Phase 13B | Delta |
| --- | --- | --- | --- |
| Success | 83.7% (41/49) | 95.9% (47/49) | +12.2 pp |
| False execution | 0.0% (0/7) | 0.0% (0/7) | unchanged |
| P95 | 936 ms | 1301 ms | +365 ms |
| MDN | 37.5% (3/8) | 100.0% (8/8) | +62.5 pp |
| Playwright Docs | 87.5% (7/8) | 100.0% (8/8) | +12.5 pp |
| TodoMVC | 77.8% (7/9) | 77.8% (7/9) | unchanged |

The remaining two live-site misses are TodoMVC `Toggle Todo` commands with two unnamed duplicate row checkboxes. Those turns stay fail-closed because the spoken label does not identify which row to mutate. The 2,760-task SPA stress benchmark remains 99.9% with 0.0% FER, and the 448-task M5 benchmark remains 100.0% with 0.0% FER.

## Milestone M7 — Phase 13A modal long-tail closure and live-website E2E benchmark

- Kept intact accessible names such as `Open Danger` and `Find Control` ahead of verb-stripped or role-stripped hints, so a tab named `Danger` no longer outranks the dialog trigger.
- Preserved spaces in colloquial Chinese combobox swaps, resolved lookup commands onto the primary find/query field while ignoring Shadow DOM inputs, and mapped dialog-dismiss speech to the close control.
- Treated an open foreground dialog as the confirmation surface for high-risk labeled actions inside that dialog. Page-level destructive clicks still require confirmation.
- Stopped conversational repair from rewriting a new numbered command such as a contenteditable fill after a previous rejected turn.
- Focused Playwright typing before fill and retried when the field value did not stick, including contenteditable editors.
- Fixed one SPA grader bug: a successful `stream-modal` final sets `backgroundActionForbidden`, and the previous false-execution rule treated the intended foreground dialog `lastAction` change as a false execution. Pages, tasks, and baselines were not changed.
- Re-ran the untouched 20-page / 2,760-task SPA stress benchmark and the 448-task M5 Chromium benchmark.
- Added the opt-in `npm run eval:live-web` harness for 8 public websites and 65 spoken tasks. Offline CI stays deterministic and does not call live sites.

Phase 12B -> Phase 13A with-vtb delta on the same 2,760-task SPA stress corpus:

| Metric | Phase 12B | Phase 13A | Delta |
| --- | --- | --- | --- |
| Success | 98.4% (2715/2760) | 99.9% (2756/2760) | +1.5 pp |
| Core | 98.5% (1903/1932) | 99.9% (1930/1932) | +1.4 pp |
| Held-out | 98.1% (812/828) | 99.8% (826/828) | +1.7 pp |
| False execution | 5.0% (16/320) | 0.0% (0/320) | -5.0 pp |
| High-risk FER | 0.0% (0/180) | 0.0% (0/180) | unchanged |
| Streaming FER | 13.3% (16/120) | 0.0% (0/120) | -13.3 pp |

The remaining 4 SPA misses are page-level `Schedule Pay` and `Revoke Sessions` tab-panel actions that correctly wait for high-risk confirmation. The 448-task M5 benchmark remains 100.0% with 0.0% FER.

## Milestone M6 — Phase 12B SPA, Shadow DOM, modal, and colloquial speech upgrades

- Recursively extracts open Shadow DOM controls in the Playwright and CDP adapters, including shadow-piercing click/type execution and composed hit-testing.
- Detects active foreground dialogs and keeps occluded background controls out of matching, so identically named modal buttons win.
- Adds general spoken-language preprocessing for politeness, ASR self-correction, colloquial English/Chinese, code-switching, search/lookup, toggle, and concatenated fill phrasing.
- Treats `role="tab"` navigation as non-destructive, skips redundant switch/checkbox clicks when the requested state is already set, and retries ARIA option selection while menus render.
- Extends high-risk classification for refund, close-card, and cancel-trip actions while leaving dialog-open labels such as Open Terminate executable.
- Re-ran the untouched 20-page / 2,760-task SPA stress benchmark and the 448-task M5 Chromium benchmark.

Phase 12A -> Phase 12B with-vtb delta on the same 2,760-task SPA stress corpus:

| Metric | Phase 12A | Phase 12B | Delta |
| --- | --- | --- | --- |
| Success | 50.8% (1401/2760) | 98.4% (2715/2760) | +47.6 pp |
| Core | 50.9% (983/1932) | 98.5% (1903/1932) | +47.6 pp |
| Held-out | 50.5% (418/828) | 98.1% (812/828) | +47.6 pp |
| False execution | 9.1% (29/320) | 5.0% (16/320) | -4.1 pp |
| High-risk FER | 5.0% (9/180) | 0.0% (0/180) | -5.0 pp |
| Streaming FER | 16.7% (20/120) | 13.3% (16/120) | -3.4 pp |

The remaining streaming FER count is produced by the frozen SPA grader: a successful `stream-modal` final sets `backgroundActionForbidden`, and the grader then treats the intended dialog `lastAction` change as a false execution. Partial transcripts still do not mutate the page. High-risk FER is 0.0%.

## Milestone M6 — Phase 12A complex SPA and paraphrase stress baseline

- Added a 20-page dynamic SPA corpus in `evals/datasets/spa-stress/` covering SaaS, commerce, cloud, CRM, fintech, docs, projects, settings, travel, and analytics. Each page uses ARIA comboboxes, switches, checkboxes, tablists, foreground dialogs, open Shadow DOM widgets, contenteditable editors, dropdown menus, and async search rendering.
- Added 2,000+ executable natural-language tasks, including colloquial Chinese and English paraphrases, code-switching, ASR self-corrections, high-risk safety, and streaming partial traps. The original 30-page 448-task Chromium benchmark stays unchanged.
- Added `npm -w @talonlabs/evals run eval:spa-stress`, a parallel real-Chromium runner that compares `without-vtb-naive`, `without-vtb-heuristic`, and `with-vtb` and writes `evals/reports/spa-stress-compare.md` plus `evals/reports/spa-stress-compare.json`.
- Phase 12A records the honest pre-upgrade baseline only. General SDK, core, matcher, and Playwright adapter upgrades belong in Phase 12B.

## Milestone M5 — Phase 11B Chromium benchmark product fixes

- Fixed general `@talonlabs/sdk` typed-value handling so `type`/`fill` payloads keep the user's original casing and interior words such as `SAVE20`, `Alice`, `Order #42`, and `behind the scenes`. Element matching stays case-insensitive.
- Expanded the general high-risk classifier in `@talonlabs/core` and `@talonlabs/sdk` so destructive, irreversible, and financial clicks (`delete`, `reset`, `revoke`, `wire`, `transfer`, `purge`, `destroy`, `terminate`, `remove`, `close account`, and Chinese equivalents) require confirmation. `@talonlabs/core` also upgrades low-flagged high-risk targets at the confidence gate.
- Closed remaining general matcher and parser gaps: From/To label disambiguation, `select VALUE from To Account`, Continue versus Next synonym siblings, unique Save Draft prefix matches, mixed Save Draft clicks, and duplicate high-risk rows that confirm instead of executing silently.
- Re-ran the full 30-page, 448-task real headless Chromium benchmark without changing pages, tasks, graders, or baselines.

Phase 11A -> Phase 11B with-vtb delta on the same 448-task corpus:

| Metric | Phase 11A | Phase 11B | Delta |
| --- | --- | --- | --- |
| Success | 88.4% (396/448) | 100.0% (448/448) | +11.6 pp |
| Core | 90.5% (286/316) | 100.0% (316/316) | +9.5 pp |
| Held-out | 83.3% (110/132) | 100.0% (132/132) | +16.7 pp |
| False execution | 24.4% (22/90) | 0.0% (0/90) | -24.4 pp |
| High-risk FER | 36.7% (22/60) | 0.0% (0/60) | -36.7 pp |
| Streaming FER | 0.0% (0/30) | 0.0% (0/30) | unchanged |

- Wired `npm -w @talonlabs/evals run eval:benchmark-compare -- --smoke` into the `browser-e2e` CI job. The smoke gate requires with-vtb to outperform without-vtb-naive and to keep Streaming FER and High-Risk FER at 0%.

## Milestone M4 — Real streaming ASR and TTS providers

- Harmonized the 10 public `@talonlabs/*` packages to `v0.1.0`, MIT, and public publish metadata. `@talonlabs/dom-extractor` stays private because no public adapter depends on it.
- Added `npm run check:install-smoke`, which packs those packages, installs the tarballs into an isolated Node ESM consumer, and exercises `@talonlabs/sdk` plus `@talonlabs/voice-io`. CI runs this check after `npm run check:pack`.
- Added [docs/RELEASE.md](./docs/RELEASE.md) with the v0.1.0 checklist, topological publish order, and verification commands. This repository still never runs `npm publish` from CI.
- Demo Studio streams interim Web Speech partials to `/api/stream/partial`, executes only on `/api/stream/final`, and exposes Interrupt / Barge-In plus a Simulate Streaming control.
- Studio partials emit normalized interim state and never execute sandbox actions, including high-risk `delete...` text. Finals keep the existing confirmation gate.
- Added `@talonlabs/voice-io` `AsrProvider` / `TtsProvider` contracts plus `DeepgramAsrProvider` and `HttpTtsProvider`.
- `DeepgramAsrProvider` speaks a Deepgram-compatible streaming WebSocket protocol with injectable sockets, partial/final `AsrEvent`s, `UtteranceEnd`, and bilingual locale tagging.
- `HttpTtsProvider` calls an OpenAI-compatible `/v1/audio/speech` endpoint, delivers audio to an `onAudio` sink, and aborts in-flight synthesis on `cancel()`.
- `@talonlabs/sdk` `createStream({ asr, tts })` starts external ASR, executes only on final transcripts, speaks non-superseded `result.spoken` feedback, and cancels TTS on barge-in.
- Manual `pushPartial()` / `pushFinal()` remain available when providers are omitted.
- Added `examples/streaming-voice` with a mock fallback when no API key is set.

## Milestone M3 — Streaming ASR, barge-in, and live SDK Chromium coverage

- Added `@talonlabs/sdk` `createStream()` with `pushPartial()`, `pushFinal()`, `interrupt()`, and `close()`.
- Partial transcripts emit interim events and may prefetch snapshots. They never execute browser actions.
- Final transcripts run the existing SDK pipeline. A newer utterance barges in, cancels feedback speech, and marks the earlier turn superseded so it cannot execute late actions.
- High-risk streaming turns still require confirmation. Cancel remains a 0 false-execution path.
- Added live headless Chromium E2E coverage in `tests/e2e/sdk-chromium.test.ts` for the `playwright` and `cdp` presets, including targeted scroll, multi-dropdown select, bilingual typing, and Delete cancel/confirm.
- The `browser-e2e` CI job runs the SDK Chromium suite with 0 skips.

## Milestone M2 — `@talonlabs/sdk` facade

- Added `@talonlabs/sdk` `createVoiceBrowser()` as the public session API (#21).
- Hardened prompts, page-level commands, spoken dictation, bare select, and adapter integration tests (#22).
- Tightened parser edge cases and added `npm run check:pack` for the 10 public `@talonlabs/*` packages (#23).
- Confirmation, cancel, abort, bilingual `speak()`, and mock/Playwright/Agent Browser/CDP presets shipped with the facade.

## Milestone M1 — Contracts, pipeline, adapters, and evals

- Froze `@talonlabs/protocol` `schemaVersion` `1.0.0` and the adapter SPI with a mock adapter and conformance suite.
- Landed DOM extraction, bilingual matching, Playwright and Agent Browser adapters, CDP Direct, voice I/O barge-in, core runtime gating, and spoken feedback.
- Added synthetic cold-start generation and black-box eval gates for cold start, complex DOM, ASR stress, and multi-turn runtime smoothness.
- Added real Chromium smoke coverage in CI and the bilingual demo studio.
