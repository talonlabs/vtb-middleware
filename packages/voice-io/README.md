# `@talonlabs/voice-io`

Maintained by Talon Labs Contributors.

Streaming ASR ingest, bilingual locale tagging, VAD turn segmentation, and barge-in cancellation.

## Public surface

- `StreamingAsrProvider` — provider-agnostic partial/final transcripts with automatic `en` / `zh` / `mixed` detection and session lifecycle.
- `MockAsrProvider` — in-memory provider for deterministic tests.
- `AsrProvider` / `TtsProvider` — pluggable streaming speech contracts used by `@talonlabs/sdk` `createStream({ asr, tts })`.
- `DeepgramAsrProvider` — Deepgram-compatible streaming WebSocket ASR with injectable `webSocketFactory`, `sendAudio()`, `finalize()`, and `keepAlive()`.
- `WhisperHttpAsrProvider` — OpenAI-compatible `/v1/audio/transcriptions` HTTP ASR with pure-TypeScript WAV encoding, local VAD endpointing, injectable `fetchImpl`, dual `AsrProvider` + `StreamingAsrProvider` contracts, immediate `speech_start` energy-frame events for sub-150 ms barge-in, and mutable `setContextPrompt` / `updateContext` for DOM-contextual Whisper prompts.
- `HttpTtsProvider` — OpenAI-compatible `/v1/audio/speech` TTS with injectable `fetchImpl`, `onAudio()` playback sink, and barge-in `cancel()`.
- `VoiceTurnController` — silence-based turn segmentation, `VoiceInput` emission (`schemaVersion` `1.0.0`), and barge-in abort of the active `AbortController`.
- `detectLanguage` / `normalizeTranscript` — locale tagging for English, Chinese, and code-switching utterances.

## Barge-in

When new user speech arrives while an action or TTS playback is active, the controller:

1. Emits a barge-in cancellation event with reason `user_speech`.
2. Aborts the active `AbortController` immediately (budget: 150 ms).
3. Emits a streaming `VoiceInput` with `bargeIn.active=true`.

`WhisperHttpAsrProvider` emits an `AsrEvent` of type `speech_start` on the first energetic PCM frame (and on resume only after sustained silence ≥180 ms), before any HTTP transcription. Brief mid-utterance energy dips do not re-emit onset or clear the PCM buffer. `@talonlabs/sdk` `createStream({ asr })` forwards that onset into `VoiceTurnController.pushVadFrame()` so TTS abort does not wait for Whisper round-trip latency.

Explicit cancel and timeout use the same abort path with reasons `explicit_cancel` and `timeout`.

## Tests

```bash
npx vitest run packages/voice-io
```
