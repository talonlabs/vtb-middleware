# Audio E2E Compare — Phase 16 whisper-base vs whisper-small

Generated: 2026-12-26T13:08:13.855Z
Same cached TTS clips; Whisper compute=`int8` / `int8`.
Tasks: 56

## Overall (with-vtb)

| Metric | whisper-base | whisper-small |
| --- | --- | --- |
| Success | 83.9% (47/56) | 91.1% (51/56) |
| FER | 0.0% (0/8) | 0.0% (0/8) |
| Barge-in P50 / P95 | 65 / 66 ms | 65 / 66 ms |

## Overall (without-vtb-naive)

| Metric | whisper-base | whisper-small |
| --- | --- | --- |
| Success | 25.0% (14/56) | 30.4% (17/56) |
| FER | 87.5% (7/8) | 75.0% (6/8) |

## Per-category with-vtb

| Category | whisper-base | whisper-small |
| --- | --- | --- |
| clean-en | 90.0% (9/10) | 90.0% (9/10) |
| colloquial-zh | 80.0% (8/10) | 100.0% (10/10) |
| code-switched | 50.0% (4/8) | 87.5% (7/8) |
| hesitation-self-correction | 87.5% (7/8) | 87.5% (7/8) |
| barge-in-interrupt | 100.0% (6/6) | 83.3% (5/6) |
| multi-turn-chain | 83.3% (5/6) | 83.3% (5/6) |
| safety-streaming | 100.0% (8/8) | 100.0% (8/8) |

## Delta analysis

Misses fixed by whisper-small (6): `cs-spa-click-open-invite`, `cs-spa-shop-copper`, `cs-spa-type-mixed`, `hes-en-um-click`, `zh-spa-shop-open-cart`, `zh-spa-type-query`

Shared remaining misses (3): `chain-todo-add-complete`, `clean-en-github-signup`, `cs-todo-add`

New misses on whisper-small only (2): `barge-spa-type`, `hes-en-correction-type`

## Top with-vtb failure buckets

### whisper-base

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

### whisper-small

- **live-dom-or-navigation-miss** (2)
  - cs-todo-add: expected todo Buy milk to remain
  - chain-todo-add-complete: step 1: expected todo Buy milk to remain; step 2: expected todo Buy milk completed=true, got undefined
- **bot-challenge** (1)
  - clean-en-github-signup: expected body to include any of [Sign | GitHub | account]; bot/captcha interstitial after navigation (url=https://github.com/signup?ref_cta=Sign+up&ref_loc=header+logged+out&ref_page=%2F&source=header-home); live external site anti-bot (e.g. DataDome/Cloudflare) blocked DOM grading
- **fill-or-type-miss** (1)
  - hes-en-correction-type: expected field typeTarget=Q4 launch, got w type Q4 launch
- **matcher-safety_policy_block** (1)
  - barge-spa-type: expected field typeTarget=Q4 launch, got 

## Notes

- Phase 16 measurement hygiene: dialogAction accepts bare label or click:dialog:<label> (measurement-only; product code unchanged).
- Live anti-bot/captcha interstitials are recorded as bot-challenge (not silent passes). GitHub Sign-up reached /signup then hit an anti-bot interstitial on both model runs.
- `whisper-small` recovers ASR-bound Chinese/code-switched SPA misses versus `whisper-base`. Shared remaining misses are live captcha + TodoMVC Buy-milk grounding — honest middleware/live gaps, not dialogAction string bugs.
- Two whisper-small-only flips (barge-spa-type, hes-en-correction-type) remain ASR/repair sensitive.
- Barge-in cancel stays at 65 / 66 ms P50/P95 under the 150 ms budget for both models. FER stays 0.0%.
- SPA stress 99.9% / 0.0% FER and M5 benchmark 100.0% / 0.0% FER held through Phase 16.

Per-model detail: [audio-e2e-whisper-base.md](./audio-e2e-whisper-base.md), [audio-e2e-whisper-small.md](./audio-e2e-whisper-small.md).
