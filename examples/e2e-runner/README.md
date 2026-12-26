# End-to-end runner

This example wires the Voice-to-Browser layers into one local pipeline:

1. Simulated `voice-io` transcripts for English, Chinese, and code-switched speech, plus barge-in.
2. Open-source local intent normalization for bilingual demo commands.
3. `core` runtime gating, high-risk confirmation, cancel, retry, and rollback.
4. `dom-extractor` snapshot extraction and bilingual `matcher` decisions.
5. Action execution through both `adapter-playwright` and `adapter-agent-browser`.
6. Bilingual `feedback` plus PII-redacted session logs.

A deterministic bilingual HTML app is served on localhost with a login form, search box, checkout/delete high-risk controls, duplicate-label buttons, and English/Chinese labels.

## Run the demo

The adapter SPI conformance suite imports Vitest, so the supported demo entrypoint is the E2E suite:

```bash
npx vitest run tests/e2e
```

`cli.ts` contains the same bilingual search and checkout path for both adapters and is covered by `tests/e2e/demo.test.ts`.

## Run the E2E suite

```bash
npx vitest run tests/e2e
```

Mocked-page integration always runs. Real headless Chromium smoke tests run only when the Playwright Chromium binary can launch.
