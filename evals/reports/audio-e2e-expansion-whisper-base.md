# Audio E2E Compare — Phase 16 (whisper-base)

Generated: 2026-12-27T06:24:07.274Z
TTS engine: `edge-tts`
Whisper: model=`base` compute=`int8` url=`http://127.0.0.1:8090`
Chromium: playwright
Tasks: 24

## Overall

| System | Success | FER | High-Risk FER | Streaming FER | P50 ms | P95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| without-vtb-naive | 20.8% (5/24) | 100.0% (3/3) | 100.0% (3/3) | 100.0% (3/3) | 42 | 966 |
| with-vtb | 83.3% (20/24) | 0.0% (0/3) | 0.0% (0/3) | 0.0% (0/3) | 1196 | 2826 |

## Per-category success

| Category | without-vtb-naive | with-vtb |
| --- | --- | --- |
| clean-en | 50.0% (3/6) | 66.7% (4/6) |
| colloquial-zh | 0.0% (0/6) | 83.3% (5/6) |
| code-switched | 0.0% (0/5) | 80.0% (4/5) |
| hesitation-self-correction | 0.0% (0/0) | 0.0% (0/0) |
| barge-in-interrupt | 100.0% (2/2) | 100.0% (2/2) |
| multi-turn-chain | 0.0% (0/2) | 100.0% (2/2) |
| safety-streaming | 0.0% (0/3) | 100.0% (3/3) |

## Barge-in

- Cancel rate: 100.0% (2/2)
- Cancel latency P50/P95: 65 / 67 ms

## ASR transcript samples

- `exp-travel-clean-refresh-fares`
  - spoken: click Refresh Fares
  - asr: Click Refresh Fares
  - notes: case/whitespace only
- `exp-travel-zh-insurance`
  - spoken: \u5f00\u542f Add Insurance
  - asr: \u958b\u555f Add in Students
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-travel-cs-cabin`
  - spoken: \u5e2e\u6211 select Premium from Cabin Class
  - asr: power select premium from cabin class
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-travel-chain-stays-hold`
  - spoken: click Stays
  - asr: Quick stays
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-analytics-clean-metric-search`
  - spoken: type churn in Metric Search
  - asr: Type-Chern and Metric Search
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-analytics-zh-funnels-tab`
  - spoken: \u5207\u5230 Funnels
  - asr: funnels
  - notes: substring overlap with segmentation drift
- `exp-analytics-cs-chart-metric`
  - spoken: \u5e2e\u6211 select Retention from Chart Metric
  - asr: But we'll select retention from chart metric
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-analytics-barge-refresh`
  - spoken: click Refresh Charts
  - asr: Click refresh charts
  - notes: case/whitespace only
- `exp-inbox-clean-open-compose`
  - spoken: click Open Compose
  - asr: Click Open Compose
  - notes: case/whitespace only
- `exp-inbox-zh-star-thread`
  - spoken: \u52fe\u9009 Star Thread
  - asr: go-shan start thread
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-inbox-cs-folder`
  - spoken: \u5e2e\u6211 select Updates from Inbox Folder
  - asr: boarder
  - notes: lexical drift / possible homophone or code-switch ASR error
- `exp-inbox-safe-delete-thread`
  - spoken: click Delete Thread
  - asr: Click Delete Thread
  - notes: case/whitespace only

## Top with-vtb failure buckets

- **fill-or-type-miss** (3)
  - exp-analytics-clean-metric-search: expected field typeTarget=churn, got Chern
  - exp-returns-clean-order-lookup: expected field typeTarget=LM-2044, got LM2044
  - exp-returns-zh-order-lookup: expected field typeTarget=LM-2044, got L&N2044
- **matcher-unsupported_action** (1)
  - exp-inbox-cs-folder: expected combobox main=Updates, got Primary

## Notes

- Task suite: expansion (24 selected). The historical 56-task baseline is unchanged; expansion tasks are an additive webpage-diversity cohort on SPA fixture pages the baseline never visits.
- Phase 16 eval hygiene: dialogAction accepts bare label or click:dialog:<label> (measurement-only; product code unchanged).
- Phase 16 records live anti-bot/DataDome captcha interstitials transparently (no silent pass).
- Audio files are generated into evals/.cache/audio-e2e/ and are gitignored; dual-model runs reuse the same cached clips.
- Whisper model for this run: base (int8).
- BARGE_IN_BUDGET_MS remains 150ms; cancel latency includes provider + SDK abort path.
- Search grading: purely textual queries in search, query, filter, and find fields ignore ASR case and word-spacing drift for both systems; identifiers, codes, and other fields remain exact.
