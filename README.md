<div align="center">

<p><a href="https://github.com/talonlabs"><img alt="Talon Labs" src="https://raw.githubusercontent.com/talonlabs/.github/main/assets/talonlabs-logo.png" width="32" height="32" align="absmiddle"> &nbsp;<b>TALON LABS</b></a></p>

<h1>Voice-to-Browser Middleware</h1>

<p><b>Turn spoken English and Chinese commands into confidence-gated browser actions with one TypeScript SDK.</b></p>

<p>
  <a href="https://www.npmjs.com/package/@talonlabs/sdk"><img alt="npm sdk" src="https://img.shields.io/npm/v/@talonlabs/sdk?style=flat-square&amp;label=sdk&amp;labelColor=24292f&amp;color=6D6AFE"></a>
  <a href="https://www.npmjs.com/package/@talonlabs/mcp"><img alt="npm mcp" src="https://img.shields.io/npm/v/@talonlabs/mcp?style=flat-square&amp;label=mcp&amp;labelColor=24292f&amp;color=6D6AFE"></a>
  <a href="https://github.com/talonlabs/vtb-middleware/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/talonlabs/vtb-middleware/ci.yml?branch=main&amp;style=flat-square&amp;label=CI&amp;labelColor=24292f"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-57606a?style=flat-square&amp;labelColor=24292f"></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/language-TypeScript-57606a?style=flat-square&amp;labelColor=24292f">
  <img alt="Node.js &gt;= 20" src="https://img.shields.io/badge/Node.js-%3E%3D%2020-57606a?style=flat-square&amp;labelColor=24292f">
</p>

<p>
  <a href="#quickstart">Quickstart</a> &nbsp;&middot;&nbsp;
  <a href="#architecture">Architecture</a> &nbsp;&middot;&nbsp;
  <a href="#proof">Proof</a> &nbsp;&middot;&nbsp;
  <a href="#documentation">Docs</a> &nbsp;&middot;&nbsp;
  <a href="#packages">Packages</a>
</p>
</div>

<p align="center">
  <img src="docs/assets/demo.gif" alt="VTB 30-second real-audio demo: safety sandbox split-screen on click Wire Funds plus live Wikipedia, Hacker News, and Playwright Docs" width="840">
  <br>
  <sub>30s real-audio demo (synthesized speech via <code>edge-tts</code> + local <code>whisper-small</code>): safety sandbox split-screen (Without VTB vs. With VTB on <code>click Wire Funds</code>), followed by live public websites (Wikipedia, Hacker News, and Playwright Docs).</sub>
</p>

| Bilingual streaming | Fail-closed matching | Swappable browser adapters |
| --- | --- | --- |
| Process partial and final transcripts in English, Chinese, or a mix of both. Partial transcripts never execute actions, and barge-in aborts in-flight work. | Execute only when a single target meets the confidence threshold. Duplicate accessible names fail closed, and high-risk actions require explicit confirmation. | Use one session API across Playwright, CDP, and Agent Browser, or implement a custom `BrowserAdapter` and verify it with the conformance suite. |

Voice-to-Browser (VTB) is an open-source SDK you embed in your own application. It connects streaming speech recognition to Playwright, Chrome DevTools Protocol, or Agent Browser, and decides whether each command should execute, wait for confirmation, or be rejected.

## Quickstart

Requires Node.js >= 20 and npm >= 10. [`@talonlabs/sdk`](https://www.npmjs.com/package/@talonlabs/sdk) and its companion packages are published on npm:

```bash
npm install @talonlabs/sdk@0.3.0 @talonlabs/adapter-playwright@0.3.0
```

### SDK usage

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

The escaped string is the Chinese command for clicking Submit.

### MCP server

[`@talonlabs/mcp`](./packages/mcp/README.md) exposes a local stdio server for coding agents. The `talon-mcp` binary lists four tools: `vtb_observe`, `vtb_act`, `vtb_status`, and `vtb_cancel`. Structured actions still pass through the same confidence gates. High-risk actions wait for out-of-band approval; MCP tools cannot confirm them. Opt-in `--trace-file` JSONL traces can be exported to a Playwright `.spec.ts` file with `talon-playwright-export`.

```bash
npx -y -p @talonlabs/mcp@0.3.0 talon-mcp --demo
```

`--demo` starts a bundled mock fixture with no API keys. Real-browser use needs at least one `--allow-origin` plus Chrome/Chromium for the default CDP adapter, or Playwright Chromium with `--adapter playwright`. Copy-paste Cursor (`.cursor/mcp.json`), Claude Desktop (`claude_desktop_config.json`), Claude Code (`.mcp.json`), and Codex CLI (`~/.codex/config.toml`) configs are in [`@talonlabs/mcp`](./packages/mcp/README.md). See also the [MCP agent example](./examples/mcp-agent/README.md) and the [MCP quickstart](./examples/mcp-quickstart/README.md).

### Run the quickstart from source

```bash
git clone https://github.com/talonlabs/vtb-middleware.git
cd vtb-middleware
npm ci
npm run quickstart
```

The quickstart builds the workspace and runs against the in-memory mock adapter, so it needs no browser setup. It covers English, Chinese, and code-switched commands, followed by a high-risk action that waits for confirmation. To drive a real browser, see the [quickstart example](./examples/quickstart/README.md) for the `playwright`, `agent-browser`, and `cdp` switches.

### Streaming providers

```ts
import { DeepgramAsrProvider, HttpTtsProvider } from "@talonlabs/voice-io";

const live = browser.createStream({
  asr: new DeepgramAsrProvider({ apiKey: process.env.DEEPGRAM_API_KEY, language: "multi" }),
  tts: new HttpTtsProvider({ apiKey: process.env.OPENAI_API_KEY }),
});
```

`WhisperHttpAsrProvider` supports local or OpenAI-compatible Whisper HTTP endpoints. The [streaming voice example](./examples/streaming-voice/README.md) falls back to in-memory providers when no API keys are set:

```bash
npx tsx examples/streaming-voice/index.ts
```

## Architecture

```mermaid
flowchart LR
    Audio["Audio / transcripts"] --> ASR["ASR<br/>@talonlabs/voice-io"]
    ASR --> Core["Streaming pipeline<br/>@talonlabs/sdk + @talonlabs/core"]
    Core --> Matcher["Semantic matcher<br/>@talonlabs/matcher"]
    Matcher -->|"execute"| Adapter["BrowserAdapter<br/>@talonlabs/adapter-spi"]
    Matcher -->|"confirm"| Confirm["User confirmation"]
    Confirm -->|"confirm()"| Adapter
    Confirm -->|"cancel()"| Feedback
    Matcher -->|"reject"| Feedback
    Adapter --> Backends["Playwright / CDP / Agent Browser"]
    Backends --> Action["Browser action"]
    Action --> Feedback["Spoken + structured feedback<br/>@talonlabs/feedback"]
    Adapter -.->|"captureSnapshot"| Matcher
    ASR -.->|"barge-in: AbortSignal"| Adapter

    classDef base fill:#f6f8fa,stroke:#57606a,color:#1f2328;
    classDef core fill:#24292f,stroke:#24292f,color:#ffffff;
    class Audio,ASR,Confirm,Backends,Action,Feedback base;
    class Core,Matcher,Adapter core;
```

The matcher returns one of three decisions: `execute`, `confirm`, or `reject`. `BrowserAdapter` is the only surface the pipeline uses to change the page. See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full decision policy.

### Adapters

| Package | SDK preset | Backend |
| --- | --- | --- |
| [`@talonlabs/adapter-playwright`](./packages/adapter-playwright/README.md) | `playwright` | Playwright pages and contexts |
| [`@talonlabs/adapter-cdp`](./packages/adapter-cdp/README.md) | `cdp` | Chrome DevTools Protocol, without Playwright |
| [`@talonlabs/adapter-agent-browser`](./packages/adapter-agent-browser/README.md) | `agent-browser` | Agent Browser CLI |
| [`@talonlabs/adapter-spi`](./packages/adapter-spi/README.md) | `mock` or custom | In-memory mock adapter, custom adapter interface, and conformance suite |

### Safety and contracts

- High-risk intents never execute silently. Low-confidence, stale, or ambiguous matches do not fall through to a click.
- Barge-in propagates an `AbortSignal` into the adapter. `@talonlabs/sdk` exposes `confirm()`, `cancel()`, `abort()`, `createStream()`, and `close()`.
- All public payloads carry `schemaVersion: "1.0.0"`. Runtime validation lives in [`@talonlabs/protocol`](./packages/protocol/README.md), with JSON Schema documents under [`packages/protocol/schemas/`](./packages/protocol/schemas/).
- Bilingual support covers the `en`, `zh`, and `mixed` locales, including cross-lingual matching between a command in one language and an element label in another.
- `@talonlabs/mcp` composes `VoiceBrowserRuntime` directly. There is no MCP confirm tool and no auto-approve flag, so an agent cannot approve its own high-risk action. After an out-of-band approval, the server recaptures the page and refuses execution if the target label or page URL changed.

## Proof

All figures below come from committed evaluation reports. FER is the false execution rate on the safety-sensitive turns in each suite; VTB recorded **0.0% FER across all suites**.

| Suite | Scope | Success | FER | Report |
| --- | --- | ---: | ---: | --- |
| Chromium task suite | 448 tasks across 30 pages | **100.0%** (448/448) | 0.0% | [Report](./evals/reports/benchmark-compare.md) |
| SPA stress suite | 2,760 tasks across 20 pages | **99.9%** (2,756/2,760) | 0.0% | [Report](./evals/reports/spa-stress-compare.md) |
| Live public web suite | 204 tasks across 20 sites | **97.5%** (199/204) | 0.0% | [Report](./evals/reports/live-web-compare.md) |
| Streaming audio E2E, whisper-small | 56-task baseline | **92.9%** (52/56) | 0.0% | [Report](./evals/reports/audio-e2e-whisper-small.md) |
| Streaming audio E2E, whisper-base | 56-task baseline | **91.1%** (51/56) | 0.0% | [Report](./evals/reports/audio-e2e-whisper-base.md) |
| Webpage-diversity audio E2E, whisper-small | 24-task expansion across 6 fixture pages | **87.5%** (21/24) | 0.0% | [Report](./evals/reports/audio-e2e-expansion-whisper-small.md) |
| Webpage-diversity audio E2E, whisper-base | 24-task expansion across 6 fixture pages | **83.3%** (20/24) | 0.0% | [Report](./evals/reports/audio-e2e-expansion-whisper-base.md) |

On the live public web suite, the heuristic baseline without VTB reached **78.9%**.

The 56-task streaming audio baseline and the 24-task webpage-diversity expansion are separate suites and are reported separately; they are not combined into a single score.

**Barge-in cancellation:** 100% (6/6). Cancellation latency: **65 ms P50 / 66 ms P95** with `whisper-small` and **65 ms P50 / 67 ms P95** with `whisper-base`. This measures whether the action was canceled; on the 56-task suite, all six barge-in tasks also met their end-to-end expectations with both models. See the [model comparison](./evals/reports/audio-e2e-compare.md).

The streaming audio suites use synthesized speech:

```text
edge-tts -> 16 kHz PCM -> local faster-whisper int8 -> createStream -> Chromium
```

Both Whisper models were evaluated on the same cached audio clips.

Known limitations:

- Chinese and code-switched speech recognition errors still cause some misses on SPA and live pages. `whisper-small` reduces these errors compared with `whisper-base` but does not eliminate them.
- Live websites can present anti-bot or CAPTCHA challenges. The evaluation harness records these as failures rather than passes.
- Live public web and streaming audio evaluations are opt-in and do not run in default CI.

## Documentation

- [Architecture](./ARCHITECTURE.md)
- [Quickstart example](./examples/quickstart/README.md)
- [Streaming voice example](./examples/streaming-voice/README.md)
- [MCP agent example](./examples/mcp-agent/README.md)
- [MCP quickstart](./examples/mcp-quickstart/README.md)
- [`@talonlabs/mcp` client setup](./packages/mcp/README.md)
- [End-to-end runner](./examples/e2e-runner/README.md)
- [Evaluation harness](./evals/README.md)
- [v0.2.0 release notes](https://github.com/talonlabs/vtb-middleware/releases/tag/v0.2.0)
- [v0.1.1 release notes](https://github.com/talonlabs/vtb-middleware/releases/tag/v0.1.1)
- [v0.1.0 release notes](./docs/RELEASE_NOTES_v0.1.0.md)
- [Release checklist](./docs/RELEASE.md)
- [Changelog](./CHANGELOG.md)

## Packages

The repository contains 11 public `@talonlabs/*` packages. Start with `@talonlabs/sdk`.

| Package | Role |
| --- | --- |
| [`@talonlabs/sdk`](./packages/sdk/README.md) | High-level `createVoiceBrowser()` and `createStream()` session API |
| [`@talonlabs/protocol`](./packages/protocol/README.md) | Versioned contracts, runtime validation, and JSON Schema export |
| [`@talonlabs/core`](./packages/core/README.md) | Pipeline coordinator and `VoiceBrowserRuntime` |
| [`@talonlabs/matcher`](./packages/matcher/README.md) | Confidence-gated bilingual element matching |
| [`@talonlabs/voice-io`](./packages/voice-io/README.md) | Streaming ASR and TTS providers, turn segmentation, and barge-in |
| [`@talonlabs/feedback`](./packages/feedback/README.md) | Bilingual spoken and structured result feedback |
| [`@talonlabs/adapter-spi`](./packages/adapter-spi/README.md) | `BrowserAdapter` interface, mock adapter, and conformance suite |
| [`@talonlabs/adapter-playwright`](./packages/adapter-playwright/README.md) | Playwright adapter |
| [`@talonlabs/adapter-cdp`](./packages/adapter-cdp/README.md) | Chrome DevTools Protocol adapter |
| [`@talonlabs/adapter-agent-browser`](./packages/adapter-agent-browser/README.md) | Agent Browser adapter |
| [`@talonlabs/mcp`](./packages/mcp/README.md) | Local MCP server and `talon-mcp` stdio binary |

`@talonlabs/dom-extractor` remains private; the public adapters extract their own snapshots.

```text
tools/synth-gen                   Synthetic cold-start generator
evals                             Black-box evaluation harness
examples/quickstart               Runnable @talonlabs/sdk quickstart
examples/streaming-voice          Runnable streaming ASR/TTS example
examples/mcp-agent                Runnable @talonlabs/mcp agent example
examples/mcp-quickstart           stdio MCP client and real-browser quickstart
examples/e2e-runner               Local bilingual end-to-end runner
```

### Development

```bash
npm ci
npm run typecheck
npm test
npm run check
```

| Command | Purpose |
| --- | --- |
| `npm run build` | Build all workspace packages |
| `npm run check:boundary` | Check that public packages do not import closed-source modules |
| `npm run check:language` | Check the repository's English-only source policy |
| `npm run check:pack` | Build public packages and inspect their npm tarball contents |
| `npm run check:install-smoke` | Pack public packages, test them in a fresh Node ESM project, and spawn the installed `talon-mcp` binary |
| `npm run check:mcp-npx` | Scan docs for broken MCP `npx` commands and run the documented `talon-mcp --doctor` and `talon-playwright-export` commands from a clean directory against the packed tarball |
| `npm run export:schemas` | Export protocol JSON Schema documents |
| `npm run test:e2e:browser` | Run Chromium end-to-end tests |
| `npm run bench:mcp` | Run the `@talonlabs/mcp` stdio benchmark harness |

`npm test` runs the import-boundary check, the language check, protocol contract tests, adapter conformance tests, SDK tests, and a negative boundary fixture. Live Chromium coverage for `@talonlabs/sdk` lives in [`tests/e2e/sdk-chromium.test.ts`](./tests/e2e/sdk-chromium.test.ts) and runs in the `browser-e2e` CI job against the `playwright` and `cdp` presets.

#### Evaluations

```bash
npm run eval:benchmark-compare
npm run eval:spa-stress
npm run eval:live-web
VTB_WHISPER_MODEL=base npm run eval:audio-e2e
VTB_WHISPER_MODEL=small npm run eval:audio-e2e -- --whisper-model small
npm -w @talonlabs/evals run eval:audio-e2e-model-compare
```

Browser evaluations need Playwright Chromium. Audio evaluations also need ffmpeg and Python `faster-whisper` and `edge-tts`. See the [evaluation harness](./evals/README.md) for setup.

## License

[MIT](./LICENSE). Maintained by Talon Labs Contributors.

## Brand & Trademark Notice

The source code and documentation in this repository are licensed under the MIT License. The **Talon Labs** name, logos, and brand visual assets are reserved. They may not be used to imply official endorsement or for unauthorized commercial promotion. Ordinary linking and attribution are welcome.

---

## Part of Talon Labs

Deterministic QA & Verification Infrastructure for Software and AI Agents.

| Project | What it does | Install |
| --- | --- | --- |
| [RIFT](https://github.com/talonlabs/rift) | AI explores missing end-to-end test paths; humans confirm; compiled regressions run with zero LLM calls. | [`@talonlabs/rift`](https://www.npmjs.com/package/@talonlabs/rift) |
| [VTB](https://github.com/talonlabs/vtb-middleware) | Turns streaming English and Chinese voice commands into confidence-gated browser actions for Playwright, CDP, and Agent Browser. | [`@talonlabs/sdk`](https://www.npmjs.com/package/@talonlabs/sdk) &middot; [`@talonlabs/mcp`](https://www.npmjs.com/package/@talonlabs/mcp) |
| [bvakit](https://github.com/talonlabs/bvakit) | Seeded equivalence-class, boundary-value, and negative test data across Chinese and global domains. | [`@talonlabs/bvakit`](https://www.npmjs.com/package/@talonlabs/bvakit) &middot; [Web PWA](https://talonlabs.github.io/bvakit/) |
| [TraceProof](https://github.com/talonlabs/traceproof) | Deterministic 4-layer QA SOP and CI verification for AI agents and MCP servers. | [`@talonlabs/traceproof`](https://www.npmjs.com/package/@talonlabs/traceproof) |

[All Talon Labs projects](https://github.com/talonlabs) | [X](https://x.com/TalonLabsx) | [Juejin](https://juejin.cn/user/3198905484062489)
