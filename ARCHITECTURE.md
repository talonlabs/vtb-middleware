# Architecture

Voice-to-Browser is a confidence-gated middleware pipeline. Speech never clicks the page directly. Every action passes through typed contracts, calibrated matching, and a fail-closed decision policy.

## End-to-end pipeline

```
microphone / transcript stream
        |
        v
   VoiceInput          packages/voice-io
        |
        v
   IntentIR            packages/core (+ optional external normalizer)
        |
        v
   DOMSnapshot         packages/dom-extractor + BrowserAdapter.captureSnapshot
        |
        v
   MatchCandidate[]    packages/matcher
        |
        v
   ConfidenceEnvelope  execute | confirm | reject
        |
        +-- reject  -> feedback, no browser mutation
        +-- confirm -> user confirmation, then execute or cancel
        +-- execute -> BrowserAdapter.executeAction
        |
        v
   ActionResult        packages/feedback
        |
        v
   TelemetryEvent      PII-redacted telemetry consumers
```

External closed-source services may read and write `packages/protocol` contracts. They do not import matcher, adapter, or core implementation packages. This public tree never depends on closed-source modules.

## Confidence gating and fail-closed guarantees

Matching produces a calibrated score in `[0, 1]` and a three-tier decision:

| Decision | Meaning |
| --- | --- |
| `execute` | Score is at or above `executeMin`, a single candidate is selected, and no fail-closed reason is present. |
| `confirm` | The system has a plausible target but must not mutate the page until the user confirms. |
| `reject` | The system refuses to act and returns an explicit reason. |

Required fail-closed reason codes include:

- `AMBIGUOUS_DUPLICATE_NAME` — two or more interactive elements share an accessible name and the utterance does not disambiguate them. Execution is forbidden.
- `LOW_CONFIDENCE` — the calibrated score is below the confirm threshold. The decision must be `reject`.
- `HIGH_RISK_CONFIRMATION_REQUIRED` — the intent is high or critical risk. The decision must be `confirm`, never silent `execute`.

Additional reason codes cover `NO_CANDIDATE`, `STALE_SNAPSHOT`, `UNSUPPORTED_ACTION`, and `SAFETY_POLICY_BLOCK`.

The protocol validators reject envelopes that violate these invariants. Runtime code is expected to fail closed: missing snapshots, adapter errors, aborted barge-in, and schema-invalid payloads never fall through to a click.

Voice barge-in is represented on `VoiceInput.bargeIn` and propagated as an `AbortSignal` into `BrowserAdapter.executeAction`. An aborted action returns or throws `ABORTED` and does not report success.

## Bilingual and code-switching strategy

v1 treats language as a first-class contract field, not a later localization pass.

- `locale` is `en`, `zh`, or `mixed`.
- Every utterance keeps `raw` and `normalized` text.
- `LanguageMetadata` records detected languages and a `codeSwitching` flag.
- Target descriptors carry `crossLingual` so a Chinese query can resolve to an English accessible name, and the reverse.
- Match candidates record `CrossLingualMatchMetadata`: query locale, element locale, strategy (`exact`, `normalized`, `transliteration`, `translation`, `semantic`, `none`), query text, and matched text.

Code-switching examples such as a Chinese verb plus an English UI label are valid `mixed` utterances. Normalization produces a language-stable action verb while preserving the original raw transcript for audit and learning.

Duplicate English labels remain a safety problem even when the utterance is Chinese. Ambiguity is computed from the snapshot, not from the utterance language.

## Adapter SPI

`BrowserAdapter` is the only browser mutation surface used by the pipeline:

- `connect` / `disconnect`
- `getCapabilities`
- `captureSnapshot`
- `executeAction` for `click`, `type`, `select`, `scroll`, `navigate`, `screenshot`
- cancellation through `AbortSignal`

Adapters declare `AdapterCapabilities` instead of forcing the core to special-case vendors. Errors use the shared `AdapterErrorCode` taxonomy. New adapters must pass `runAdapterConformanceSuite` against the standard fixture page, including duplicate accessible names and barge-in abort.

Playwright and Agent Browser are the first production adapters. CDP Direct, Chrome Extension, Stagehand, and Browser Use can be added later without changing protocol contracts.

## MCP agent surface

`@talonlabs/mcp` is a local stdio server for coding agents. It composes `VoiceBrowserRuntime` directly and never wraps `VoiceBrowser.speak()`, so an agent cannot approve a pending high-risk confirmation by sending confirmation-like text through a tool.

The server exposes four tools:

- `vtb_observe` returns a compact, untrusted page of visible interactive elements.
- `vtb_act` performs one structured action through the matcher confidence gates.
- `vtb_status` returns the stored result for a request ID.
- `vtb_cancel` cancels one active or pending request.

Agent policy may only tighten execute, confirm, or reject decisions. Risky actions wait for an out-of-band local approval window. stdout carries only MCP JSON-RPC traffic; diagnostics go to stderr.

## Synthetic cold-start to user-session learning flywheel

The matcher and intent normalizer cannot wait for production traffic.

1. **Cold start.** `tools/synth-gen` produces synthetic pages, bilingual and code-switching utterances, gold targets, and hard negatives such as duplicate names and high-risk verbs.
2. **Black-box evals.** `evals/` scores exact-match accuracy, fail-closed precision, confirmation rate, barge-in abort success, and latency against frozen fixtures.
3. **Gated execution.** Production sessions emit `ActionResult` and user correction, retry, and cancel signals.
4. **PII-safe learning.** External telemetry consumers read `TelemetryEvent` only. Raw passwords, tokens, card numbers, emails, and phone numbers are forbidden. Redaction must already be applied.
5. **Model and policy updates.** External normalizers and matcher thresholds improve from redacted session outcomes, then re-enter the eval harness before release.

The flywheel never writes raw secrets into telemetry, and this public tree never imports closed-source learning or model services.
