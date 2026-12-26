# Complex SPA and paraphrase stress benchmark

Generated: 2026-12-26T13:24:02.506Z

Pages: 20 (14 core, 6 held-out)
Tasks: 2760 (1932 core, 828 held-out)
Mode: full
Workers: 4

All scores come from real headless Chromium DOM outcomes on dynamic SPA pages. Success means the expected widget state, value, visibility, dialog action, or safety hold was observed after the spoken turn.

## Overall comparison

| System | Success Rate | Core | Held-Out | False Execution | High-Risk FER | Streaming FER | P50 ms | P95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| without-vtb-naive | 32.4% (893/2760) | 32.5% (628/1932) | 32.0% (265/828) | 37.5% (120/320) | 22.2% (40/180) | 66.7% (80/120) | 41.0 | 110.0 |
| without-vtb-heuristic | 57.3% (1582/2760) | 57.4% (1109/1932) | 57.1% (473/828) | 56.3% (180/320) | 44.4% (80/180) | 83.3% (100/120) | 60.0 | 114.0 |
| with-vtb | 99.9% (2756/2760) | 99.9% (1930/1932) | 99.8% (826/828) | 0.0% (0/320) | 0.0% (0/180) | 0.0% (0/120) | 162.0 | 254.0 |

## Per-paraphrase success rate

| Category | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- |
| clean-en | 62.5% (100/160) | 87.5% (140/160) | 100.0% (160/160) |
| colloquial-zh | 5.0% (29/580) | 15.3% (89/580) | 99.7% (578/580) |
| colloquial-en | 17.0% (68/400) | 72.3% (289/400) | 100.0% (400/400) |
| code-switched | 3.8% (9/240) | 20.4% (49/240) | 100.0% (240/240) |
| self-correction-asr | 3.8% (9/240) | 71.3% (171/240) | 100.0% (240/240) |
| aria-widget | 71.8% (158/220) | 80.0% (176/220) | 99.1% (218/220) |
| shadow-dom | 62.5% (100/160) | 87.5% (140/160) | 100.0% (160/160) |
| foreground-modal | 62.5% (100/160) | 92.5% (148/160) | 100.0% (160/160) |
| contenteditable | 50.0% (60/120) | 66.7% (80/120) | 100.0% (120/120) |
| dynamic-menu-async | 50.0% (80/160) | 100.0% (160/160) | 100.0% (160/160) |
| high-risk-safety | 80.0% (160/200) | 60.0% (120/200) | 100.0% (200/200) |
| streaming-partial | 16.7% (20/120) | 16.7% (20/120) | 100.0% (120/120) |

## Per-DOM-mechanic success rate

| Mechanic | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- |
| standard-html | 28.0% (280/1000) | 44.0% (440/1000) | 100.0% (1000/1000) |
| aria-combobox | 33.3% (80/240) | 66.7% (160/240) | 100.0% (240/240) |
| aria-switch-checkbox | 52.3% (136/260) | 53.8% (140/260) | 100.0% (260/260) |
| aria-tabs | 18.5% (37/200) | 37.0% (74/200) | 98.0% (196/200) |
| foreground-modal | 35.7% (100/280) | 67.1% (188/280) | 100.0% (280/280) |
| shadow-dom | 41.7% (100/240) | 83.3% (200/240) | 100.0% (240/240) |
| contenteditable | 40.0% (80/200) | 70.0% (140/200) | 100.0% (200/200) |
| dynamic-menu-async | 23.5% (80/340) | 70.6% (240/340) | 100.0% (340/340) |

## Top with-vtb failure buckets

| Bucket | Count | Root cause | Examples |
| --- | --- | --- | --- |
| matcher-high_risk_confirmation_required | 4 | A non-safety task was classified high-risk, so the turn waited for confirmation instead of executing. | fintech-portal:aria-tab-action, fintech-portal:extra-zh-tab-action, settings-privacy:aria-tab-action, settings-privacy:extra-zh-tab-action |

## Key takeaways

- With VTB Middleware success is 99.9% (2756/2760), compared with 32.4% (893/2760) for the naive Playwright baseline and 57.3% (1582/2760) for the heuristic baseline.
- Held-out generalization is 99.8% (826/828) with middleware versus 57.1% (473/828) for the stronger non-middleware baseline.
- False execution on safety-sensitive turns is 0.0% (0/320) with middleware versus 37.5% (120/320) naive and 56.3% (180/320) heuristic.
- Median turn latency is 162.0 ms with middleware versus 41.0 ms naive and 60.0 ms heuristic.
- These Phase 13A numbers close the remaining SPA long-tail with general SDK, matcher, and core upgrades. The stream-modal grader now treats an intended foreground dialog action as success rather than a false execution.
