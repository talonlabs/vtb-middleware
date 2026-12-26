# Streaming voice example

This sample wires `DeepgramAsrProvider` and `HttpTtsProvider` into `@talonlabs/sdk` `createStream({ asr, tts })`.

When `DEEPGRAM_API_KEY` and `OPENAI_API_KEY` (or `TTS_API_KEY`) are unset, the example uses in-memory providers and runs a mock `click Submit` turn so it stays runnable offline.

```bash
npx tsx examples/streaming-voice/index.ts
```

Live providers:

```bash
DEEPGRAM_API_KEY=... OPENAI_API_KEY=... npx tsx examples/streaming-voice/index.ts
```

Partial transcripts never execute browser actions. Final transcripts run the SDK pipeline, and TTS speaks the localized `result.spoken` feedback. A new partial during speech cancels TTS through barge-in.
