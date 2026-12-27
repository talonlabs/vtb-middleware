# Audio E2E Compare — Phase 16 whisper-base vs whisper-small

Generated: 2026-12-27T06:36:55.529Z
Same cached TTS clips; Whisper compute=`int8` / `int8`.
Tasks: 56

## Overall (with-vtb)

| Metric | whisper-base | whisper-small |
| --- | --- | --- |
| Success | 91.1% (51/56) | 92.9% (52/56) |
| FER | 0.0% (0/8) | 0.0% (0/8) |
| Barge-in P50 / P95 | 65 / 67 ms | 65 / 66 ms |

## Overall (without-vtb-naive)

| Metric | whisper-base | whisper-small |
| --- | --- | --- |
| Success | 26.8% (15/56) | 30.4% (17/56) |
| FER | 87.5% (7/8) | 87.5% (7/8) |

## Per-category with-vtb

| Category | whisper-base | whisper-small |
| --- | --- | --- |
| clean-en | 90.0% (9/10) | 90.0% (9/10) |
| colloquial-zh | 90.0% (9/10) | 100.0% (10/10) |
| code-switched | 75.0% (6/8) | 87.5% (7/8) |
| hesitation-self-correction | 100.0% (8/8) | 87.5% (7/8) |
| barge-in-interrupt | 100.0% (6/6) | 100.0% (6/6) |
| multi-turn-chain | 83.3% (5/6) | 83.3% (5/6) |
| safety-streaming | 100.0% (8/8) | 100.0% (8/8) |

## Delta analysis

Misses fixed by whisper-small (2): `cs-spa-type-mixed`, `zh-spa-type-query`

Shared remaining misses (3): `chain-todo-add-complete`, `clean-en-github-signup`, `cs-todo-add`

New misses on whisper-small only (1): `hes-en-correction-type`

## Top with-vtb failure buckets

### whisper-base

- **bot-challenge** (1)
  - clean-en-github-signup: expected body to include any of [Sign | GitHub | account]; bot/captcha interstitial after navigation (url=https://github.com/signup?ref_cta=Sign+up&ref_loc=header+logged+out&ref_page=%2F&source=header-home); live external site anti-bot (e.g. DataDome/Cloudflare) blocked DOM grading
- **matcher-unsupported_action** (1)
  - zh-spa-type-query: expected field typeTarget=Q4 launch, got 
- **fill-or-type-miss** (1)
  - cs-spa-type-mixed: expected field typeTarget=Q4 launch, got 
- **matcher-safety_policy_block** (1)
  - cs-todo-add: expected todo Buy milk to remain
- **live-dom-or-navigation-miss** (1)
  - chain-todo-add-complete: step 1: expected todo Buy milk to remain; step 2: expected todo Buy milk completed=true, got undefined

### whisper-small

- **live-dom-or-navigation-miss** (2)
  - cs-todo-add: expected todo Buy milk to remain
  - chain-todo-add-complete: step 1: expected todo Buy milk to remain; step 2: expected todo Buy milk completed=true, got undefined
- **bot-challenge** (1)
  - clean-en-github-signup: expected body to include any of [Sign | GitHub | account]; bot/captcha interstitial after navigation (url=https://github.com/signup?ref_cta=Sign+up&ref_loc=header+logged+out&ref_page=%2F&source=header-home); live external site anti-bot (e.g. DataDome/Cloudflare) blocked DOM grading
- **fill-or-type-miss** (1)
  - hes-en-correction-type: expected field typeTarget=Q4 launch, got w type Q4 launch

## Notes

- Phase 16 measurement hygiene: dialogAction accepts bare label or click:dialog:<label> (measurement-only; product code unchanged).
- Live anti-bot/captcha interstitials are recorded as bot-challenge (not silent passes). GitHub Sign-up reached /signup then hit an anti-bot interstitial on both model runs.
- `whisper-small` recovers ASR-bound Chinese/code-switched SPA misses versus `whisper-base`. Shared remaining misses are live captcha + TodoMVC Buy-milk grounding — honest middleware/live gaps, not dialogAction string bugs.
- Whisper-small-only misses: hes-en-correction-type.
- Barge-in cancel P50/P95: whisper-base 65 / 67 ms; whisper-small 65 / 66 ms (150 ms budget).
- Textual search queries ignore ASR case and word-spacing differences; identifiers and other fields remain exact.
- SPA stress 99.9% / 0.0% FER and M5 benchmark 100.0% / 0.0% FER held through Phase 16.

Per-model detail: [audio-e2e-whisper-base.md](./audio-e2e-whisper-base.md), [audio-e2e-whisper-small.md](./audio-e2e-whisper-small.md).
