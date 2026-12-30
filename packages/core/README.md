# `@talonlabs/core`

Maintained by Talon Labs Contributors.

Open-source voice-to-browser pipeline coordinator. The runtime accepts a `VoiceInput`, normalizes it through an `IntentNormalizer`, captures a snapshot from a `BrowserAdapter`, matches elements, enforces the three-tier confidence gate, and reports outcomes through a `FeedbackSink`.

## Pipeline

```
VoiceInput
  -> IntentNormalizer
  -> BrowserAdapter.captureSnapshot()
  -> ElementMatcher
  -> Confidence gate (execute | confirm | reject)
  -> BrowserAdapter.executeAction()
  -> FeedbackSink
  -> optional TelemetrySink
```

## Lifecycle states

`idle`, `normalizing`, `matching`, `awaiting_confirmation`, `executing`, `completed`, `rejected`, `canceled`, `errored`.

## Confidence gating

- `execute`: run the adapter action immediately.
- `confirm`: pause in `awaiting_confirmation`, emit top candidates, and execute only after `confirm()`. `decline()`, barge-in, or confirm timeout cancel the turn.
- `reject`: fail closed. `executeAction()` is never called. The structured fail-closed reason is sent to `FeedbackSink`.

High-risk and confirmation-required intents are upgraded to `confirm` even if a matcher returns `execute`. The general classifier also treats destructive, irreversible, and financial click targets as confirmation-required. Schema-invalid envelopes fail closed.

`VoiceBrowserRuntimeOptions.finalDecisionPolicy` runs after the confidence gate and adapter capability check. The policy may only preserve or tighten a decision. Invalid output fails closed with `SAFETY_POLICY_BLOCK`. `preserveTypedValues: true` skips speech-oriented typed-value grounding so structured callers keep the exact text they supplied. Both options default to the existing voice behavior.

## Cancellation and timeouts

`VoiceBrowserRuntime.cancel()` aborts the in-flight `AbortController`. Normalization, matching, and execution observe the signal and settle in `canceled`. Per-step timeouts (`normalizeMs`, `captureMs`, `matchMs`, `executeMs`, `confirmMs`) abort the current step and report `TIMEOUT`, except confirm timeout which cancels the pending turn.

## Telemetry

Telemetry is disabled by default. The runtime makes no outbound telemetry calls unless `telemetryEnabled` is `true` and a `TelemetrySink` is provided. Enabled events are PII-redacted `TelemetryEvent` objects validated by `@talonlabs/protocol`.

## Plugins

`PluginRegistry` registers `IntentNormalizer`, `ElementMatcher`, `FeedbackSink`, and optional `TelemetrySink` implementations. `VoiceBrowserRuntime.fromRegistry()` constructs a runtime from that registry.
