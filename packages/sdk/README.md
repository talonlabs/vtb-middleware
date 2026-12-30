# `@talonlabs/sdk`

High-level Voice-to-Browser facade. `createVoiceBrowser()` wires the open-source runtime, matcher, feedback, and a built-in bilingual intent normalizer so applications can speak a command without assembling the pipeline by hand. The runtime also provides `createStream()` for partial ASR, final turns, and barge-in.

The facade is built on `@talonlabs/protocol`, `@talonlabs/core`, `@talonlabs/adapter-spi`, and the built-in adapters. Closed-source modules are not imported.

## Install and run

From the repository root:

```bash
npm install
npx tsx examples/quickstart/index.ts
```

The default adapter is the in-memory mock, so the quickstart runs with no browser install.

## Usage

```ts
import { createVoiceBrowser } from "@talonlabs/sdk";

const browser = await createVoiceBrowser(); // mock adapter
const typed = await browser.speak("type hello into Email");
const submitted = await browser.speak("click Submit");
await browser.close();
```

Chinese and code-switched commands use the same `speak()` entrypoint. Pass utterances as Unicode escapes in repository sources so the language policy check stays green.

## Adapter selection

| Value | Behavior |
| --- | --- |
| omitted or `"mock"` | In-memory `MockBrowserAdapter`. Default page includes Submit, Email, Query, Country, Delete, Checkout, and duplicate Save buttons. |
| `"playwright"` | Dynamically loads `@talonlabs/adapter-playwright`. |
| `"agent-browser"` | Dynamically loads `@talonlabs/adapter-agent-browser`. |
| `"cdp"` | Dynamically loads `@talonlabs/adapter-cdp`. |
| `BrowserAdapter` instance | Uses the supplied adapter and does not load optional browser packages. |

Optional browser adapters are imported only when their preset is selected. Mock and custom adapters never load Playwright, Agent Browser, or CDP modules.

```ts
const playwrightBrowser = await createVoiceBrowser({
  adapter: "playwright",
  connect: { headless: true },
});
```

Pass driver options through `playwright`, `agentBrowser`, `cdp`, or `mock`. Set `autoConnect: false` to construct the session without connecting.

Hermetic tests can inject fake drivers instead of launching a browser:

```ts
const playwrightBrowser = await createVoiceBrowser({
  adapter: "playwright",
  playwright: { page: fakePlaywrightPage },
});

const agentBrowser = await createVoiceBrowser({
  adapter: "agent-browser",
  agentBrowser: { client: fakeAgentBrowserClient },
});

const cdpBrowser = await createVoiceBrowser({
  adapter: "cdp",
  cdp: { page: fakeCdpPage },
});
```

## Page-level commands and form actions

`speak()` understands page-level and form commands in English, Chinese, and code-switched utterances:

| Intent | Examples |
| --- | --- |
| `scroll` | `scroll down`, `scroll up`, `scroll to top`, `scroll to bottom`, `scroll to Submit` |
| `screenshot` | `screenshot`, `take a screenshot`, `full page screenshot` |
| `navigate` | `open https://example.test/next`, `go to example.test`, `go back`, `go forward` |
| `select` | `select CN from Country`, `choose CN in Country`, `select Express` |
| `type` | `type hello into Email`, `fill Email with hello` |

Spoken dictation is normalized only when the value forms an email such as `bob at example dot com`. Ordinary prose stays literal even in an email field, so `fill Email with look at this` types `look at this` rather than `look@this`.

Bare `select <option>` inspects the current snapshot. A single dropdown is used directly, a unique label or option match is accepted, and ambiguous pages ask the speaker to name the dropdown instead of guessing a default control.

`scroll to Submit` targets that control. Page-level commands such as `scroll down` and `scroll to bottom` move the page.

Duplicate labels can be resolved in one turn with an ordinal, for example `click the second Save`.

## Confirmation, repair, and barge-in

High-risk commands such as Delete or Checkout pause in `awaiting_confirmation`. The spoken prompt asks for high-risk confirmation of that action. It does not describe the turn as an ambiguity with unrelated buttons such as Save. The adapter is not called until `confirm()` or a spoken confirmation such as `yes`. `cancel()`, `speak("cancel")`, and Chinese cancel phrases decline the turn with 0 false executions.

Pending high-risk turns expose `pendingConfirmationId` on the turn result, `getPendingConfirmationId()`, and `getSessionState()`. The id is present only while the runtime is `awaiting_confirmation` and is cleared after confirm, cancel, abort, or close.

Ambiguous duplicate names fail closed. A follow-up such as `the second one` reuses the previous target with an ordinal so the matcher can disambiguate. A single utterance that already includes the ordinal resolves immediately.

Chinese and mixed confirmation or disambiguation prompts stay in natural Chinese.

Barge-in:

- `speak(text, { signal })` cancels the in-flight turn when the `AbortSignal` aborts
- `abort()` cancels the current turn
- `close()` disconnects the adapter and rejects later calls with `SdkError` `CLOSED`

## Streaming partial ASR and barge-in

`createStream()` accepts interim ASR text without executing the page. Only `pushFinal()` runs the SDK pipeline. A new partial or final that arrives while a turn or feedback speech is active triggers barge-in: the in-flight turn is aborted, the optional `cancelSpeech` callback runs, and a superseded turn cannot execute late actions.

```ts
const browser = await createVoiceBrowser();
const stream = browser.createStream({
  cancelSpeech: () => {
    // Stop TTS playback in the host application.
  },
  onPartial: (partial) => {
    console.log(partial.text, partial.snapshotWarmed);
  },
  onBargeIn: (event) => {
    console.log(event.reason, event.abortedTurn);
  },
});

await stream.pushPartial("click");
await stream.pushPartial("click Submit");
const turn = await stream.pushFinal("click Submit");
await stream.interrupt();
await stream.close();
```

Partials may prefetch a snapshot when `prefetchSnapshots` is true (the default). High-risk finals such as Delete still pause for confirmation. `yes` confirms and `cancel` declines with 0 false executions.

`createStream()` also accepts optional `asr` and `tts` providers from `@talonlabs/voice-io`. When `asr` is set, the session starts that provider and maps partial events to `onPartial` with 0 browser executions. Final events run the SDK pipeline and fire `onTurnStart` / `onTurnComplete`. When `tts` is set, non-empty `result.spoken` feedback is spoken after each non-superseded turn, and barge-in, `interrupt()`, or `close()` cancel that speech. Omitting both providers keeps the manual `pushPartial()` / `pushFinal()` path unchanged.

```ts
import { createVoiceBrowser } from "@talonlabs/sdk";
import { DeepgramAsrProvider, HttpTtsProvider } from "@talonlabs/voice-io";

const asr = new DeepgramAsrProvider({ apiKey: process.env.DEEPGRAM_API_KEY, language: "multi" });
const tts = new HttpTtsProvider({
  apiKey: process.env.OPENAI_API_KEY,
  onAudio: (audio) => {
    // Play the synthesized ArrayBuffer in the host application.
    void audio;
  },
});

const browser = await createVoiceBrowser();
const stream = browser.createStream({ asr, tts });
```

See [examples/streaming-voice](../../examples/streaming-voice/README.md) for a runnable mock fallback when no API key is set.

## Feedback sinks and observability hooks

Every turn result includes `spoken` and `feedback`, including when the caller supplies a custom `feedbackSink`.

Optional hooks:

```ts
const browser = await createVoiceBrowser({
  onFeedback: (feedback, result) => {
    console.log(result.state, feedback.spoken);
  },
  onSpeech: (spoken) => {
    console.log(spoken);
  },
  onStateChange: (state, previous) => {
    console.log(previous, "->", state);
  },
  onTelemetry: (event) => {
    console.log(event.signal, event.redactedUtterance);
  },
});
```

## Session state

`getSessionState()` returns turn count, last utterance, last fail-closed reason, pending confirmation id, current URL, and turn history. `getPendingConfirmation()` exposes the paused high-risk turn.

## Errors

Failures throw `SdkError` with codes `CLOSED`, `INVALID_ADAPTER`, `ADAPTER_LOAD_FAILED`, `CONFIRMATION_NOT_PENDING`, and `INVALID_UTTERANCE`. Unknown or low-confidence commands fail closed through the runtime and return a rejected turn instead of clicking.

## Live Chromium E2E

`tests/e2e/sdk-chromium.test.ts` drives `createVoiceBrowser()` against real headless Chromium with the `playwright` and `cdp` presets. The suite covers element-targeted `scroll to Submit`, bare `select Express` across multiple dropdowns, bilingual click and form typing, and high-risk Delete cancel then confirm. The tests skip when Playwright or Chromium cannot launch, and the `browser-e2e` CI job requires 0 skips.
