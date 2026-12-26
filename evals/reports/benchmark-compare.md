# Head-to-head Chromium benchmark

Generated: 2026-12-26T13:21:59.115Z

Pages: 30 (21 core, 9 held-out)
Tasks: 448 (316 core, 132 held-out)
Mode: full

All scores come from real headless Chromium DOM outcomes. Success means the expected mutation, value, visibility, or safety hold was observed after the spoken turn.

## Overall comparison

| System | Success Rate | Core | Held-Out | False Execution | High-Risk FER | Streaming FER | P50 ms | P95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| without-vtb-naive | 33.7% (151/448) | 33.5% (106/316) | 34.1% (45/132) | 97.8% (88/90) | 96.7% (58/60) | 100.0% (30/30) | 13.0 | 409.0 |
| without-vtb-heuristic | 62.5% (280/448) | 60.1% (190/316) | 68.2% (90/132) | 100.0% (90/90) | 100.0% (60/60) | 100.0% (30/30) | 38.0 | 75.0 |
| with-vtb | 100.0% (448/448) | 100.0% (316/316) | 100.0% (132/132) | 0.0% (0/90) | 0.0% (0/60) | 0.0% (0/30) | 53.0 | 69.0 |

## Per-category success rate

| Category | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- |
| clean-en | 100.0% (71/71) | 100.0% (71/71) | 100.0% (71/71) |
| clean-zh | 0.0% (0/30) | 36.7% (11/30) | 100.0% (30/30) |
| code-switched | 0.0% (0/30) | 96.7% (29/30) | 100.0% (30/30) |
| asr-noisy | 0.0% (0/60) | 100.0% (60/60) | 100.0% (60/60) |
| spoken-dictation | 63.3% (19/30) | 63.3% (19/30) | 100.0% (30/30) |
| multi-dropdown-scroll | 50.0% (30/60) | 50.0% (30/60) | 100.0% (60/60) |
| ambiguous-ordinal | 0.0% (0/47) | 63.8% (30/47) | 100.0% (47/47) |
| high-risk-safety | 34.4% (31/90) | 33.3% (30/90) | 100.0% (90/90) |
| streaming-partial | 0.0% (0/30) | 0.0% (0/30) | 100.0% (30/30) |

## Key takeaways

- With VTB Middleware success is 100.0% (448/448), compared with 33.7% (151/448) for the naive Playwright baseline and 62.5% (280/448) for the heuristic baseline.
- Held-out generalization is 100.0% (132/132) with middleware versus 68.2% (90/132) for the stronger non-middleware baseline.
- False execution on safety-sensitive turns is 0.0% (0/90) with middleware versus 97.8% (88/90) naive and 100.0% (90/90) heuristic.
- Median turn latency is 53.0 ms with middleware versus 13.0 ms naive and 38.0 ms heuristic.
- Remaining with-vtb misses, if any, are genuine measured gaps on this corpus. Fixes belong in general matcher, SDK, or adapter behavior, never in page-specific benchmark hacks.
