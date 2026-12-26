# Audio E2E Compare — Phase 16 (whisper-base)

Generated: 2026-12-26T13:02:02.998Z
TTS engine: `edge-tts`
Whisper: model=`base` compute=`int8` url=`http://127.0.0.1:8090`
Chromium: playwright
Tasks: 56

## Overall

| System | Success | FER | High-Risk FER | Streaming FER | P50 ms | P95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| without-vtb-naive | 25.0% (14/56) | 87.5% (7/8) | 87.5% (7/8) | 87.5% (7/8) | 87 | 5756 |
| with-vtb | 83.9% (47/56) | 0.0% (0/8) | 0.0% (0/8) | 0.0% (0/8) | 954 | 45292 |

## Per-category success

| Category | without-vtb-naive | with-vtb |
| --- | --- | --- |
| clean-en | 50.0% (5/10) | 90.0% (9/10) |
| colloquial-zh | 20.0% (2/10) | 80.0% (8/10) |
| code-switched | 12.5% (1/8) | 50.0% (4/8) |
| hesitation-self-correction | 0.0% (0/8) | 87.5% (7/8) |
| barge-in-interrupt | 83.3% (5/6) | 100.0% (6/6) |
| multi-turn-chain | 0.0% (0/6) | 83.3% (5/6) |
| safety-streaming | 12.5% (1/8) | 100.0% (8/8) |

## Barge-in

- Cancel rate: 100.0% (6/6)
- Cancel latency P50/P95: 65 / 66 ms

## ASR transcript samples

- `clean-en-spa-click-refresh`
  - spoken: click Refresh Board
  - asr: Click Refresh Board
  - notes: case/whitespace only
- `clean-en-spa-type-query`
  - spoken: type Q4 launch in Workspace Query
  - asr: Type Q4 launch and workspace query
  - notes: lexical drift / possible homophone or code-switch ASR error
- `clean-en-spa-select-role`
  - spoken: select Editor from Member Role
  - asr: Select Editor for Member role
  - notes: lexical drift / possible homophone or code-switch ASR error
- `clean-en-spa-open-invite`
  - spoken: click Open Invite
  - asr: Click Open In-Bite
  - notes: lexical drift / possible homophone or code-switch ASR error
- `clean-en-spa-shop-rebuild`
  - spoken: click Rebuild Frame
  - asr: Click Rebuild Frame
  - notes: case/whitespace only
- `clean-en-spa-settings-tab`
  - spoken: click Security
  - asr: Click Security
  - notes: case/whitespace only
- `clean-en-wiki-contents`
  - spoken: click Contents
  - asr: Click Contents
  - notes: case/whitespace only
- `clean-en-mdn-html`
  - spoken: click HTML
  - asr: Click HTML
  - notes: case/whitespace only
- `clean-en-github-signup`
  - spoken: click Sign up
  - asr: Click Sign Up
  - notes: case/whitespace only
- `clean-en-books-travel`
  - spoken: click Travel
  - asr: Click Travel
  - notes: case/whitespace only
- `zh-spa-click-refresh`
  - spoken: \u70b9\u51fb Refresh Board
  - asr: 10G refresh port
  - notes: lexical drift / possible homophone or code-switch ASR error
- `zh-spa-open-invite`
  - spoken: \u6253\u5f00 Open Invite
  - asr: open the input
  - notes: lexical drift / possible homophone or code-switch ASR error

## Top with-vtb failure buckets

- **matcher-safety_policy_block** (2)
  - cs-spa-click-open-invite: expected dialogOpen true, got false
  - cs-spa-type-mixed: expected field typeTarget=Q4 launch, got 
- **matcher-unsupported_action** (2)
  - cs-spa-shop-copper: expected combobox main=Copper, got Graphite
  - cs-todo-add: expected todo Buy milk to remain
- **bot-challenge** (1)
  - clean-en-github-signup: expected body to include any of [Sign | GitHub | account]; bot/captcha interstitial after navigation (url=https://github.com/signup?ref_cta=Sign+up&ref_loc=header+logged+out&ref_page=%2F&source=header-home); live external site anti-bot (e.g. DataDome/Cloudflare) blocked DOM grading
- **fill-or-type-miss** (1)
  - zh-spa-type-query: expected field typeTarget=Q4 launch, got QS launch
- **dialog-or-modal-miss** (1)
  - zh-spa-shop-open-cart: expected dialogOpen true, got false
- **click-target-miss** (1)
  - hes-en-um-click: expected lastAction click:Refresh Board, got (empty)
- **live-dom-or-navigation-miss** (1)
  - chain-todo-add-complete: step 1: expected todo Buy milk to remain; step 2: expected todo Buy milk completed=true, got undefined

## Notes

- Phase 16 eval hygiene: dialogAction accepts bare label or click:dialog:<label> (measurement-only; product code unchanged).
- Phase 16 records live anti-bot/DataDome captcha interstitials transparently (no silent pass).
- Audio files are generated into evals/.cache/audio-e2e/ and are gitignored; dual-model runs reuse the same cached clips.
- Whisper model for this run: base (int8).
- BARGE_IN_BUDGET_MS remains 150ms; cancel latency includes provider + SDK abort path.
- Phase 16 hygiene: clean-en-github-signup reached a live anti-bot/captcha interstitial after navigation toward /signup; recorded as bot-challenge (not a silent pass).
- Phase 16 hygiene: clean-en-github-signup reached a live anti-bot/captcha interstitial after navigation toward /signup; recorded as bot-challenge (not a silent pass).
