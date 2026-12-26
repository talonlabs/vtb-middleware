# Live website voice-command benchmark (Phase 14A)

Generated: 2026-12-26T06:35:45.278Z

Sites: 20 (reachable 20; core 13; held-out 7)
Tasks: 204 (core 135; held-out 69)
Workers: 2
Mode: full

All scores come from real headless Chromium on public production websites. Success means the expected URL, field value, dialog, table/form state, multi-turn chain progression, or safety hold was observed after the spoken turn(s). Unreachable sites are recorded honestly and omitted from pass-rate denominators. This is the honest pre-upgrade Phase 14A baseline; packages were not modified for this run.

## Site reachability, split, and domain group

| Site | Split | Domain | Reachable | Status | Error |
| --- | --- | --- | --- | --- | --- |
| zh-wikipedia | core | chinese-web | yes | 200 |  |
| mdn-zh | core | chinese-web | yes | 200 |  |
| runoob | core | chinese-web | yes | 200 |  |
| vue-cn | core | chinese-web | yes | 200 |  |
| react-zh | held-out | chinese-web | yes | 200 |  |
| python-zh | held-out | chinese-web | yes | 200 |  |
| todomvc | core | ecommerce-forms-tables | yes | 200 |  |
| books-toscrape | core | ecommerce-forms-tables | yes | 200 |  |
| demoblaze | core | ecommerce-forms-tables | yes | 200 |  |
| the-internet | core | ecommerce-forms-tables | yes | 200 |  |
| datatables | held-out | ecommerce-forms-tables | yes | 200 |  |
| expandtesting | held-out | ecommerce-forms-tables | yes | 200 |  |
| wikipedia | core | docs-community | yes | 200 |  |
| mdn | core | docs-community | yes | 200 |  |
| github | core | docs-community | yes | 200 |  |
| hacker-news | core | docs-community | yes | 200 |  |
| playwright-docs | core | docs-community | yes | 200 |  |
| python-docs | held-out | docs-community | yes | 200 |  |
| react-dev | held-out | docs-community | yes | 200 |  |
| typescript | held-out | docs-community | yes | 200 |  |

## Overall comparison

| System | Success | Core | Held-Out | False Execution | P50 ms | P95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| without-vtb-naive | 65.7% (134/204) | 54.8% (74/135) | 87.0% (60/69) | 0.0% (0/24) | 720.0 | 3214.0 |
| without-vtb-heuristic | 78.9% (161/204) | 71.9% (97/135) | 92.8% (64/69) | 0.0% (0/24) | 745.0 | 3220.0 |
| with-vtb | 97.5% (199/204) | 97.0% (131/135) | 98.6% (68/69) | 0.0% (0/24) | 1277.0 | 4797.0 |

## Per-domain-group success rate

| Domain | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- |
| chinese-web | 75.9% (41/54) | 83.3% (45/54) | 98.1% (53/54) |
| ecommerce-forms-tables | 60.0% (39/65) | 76.9% (50/65) | 93.8% (61/65) |
| docs-community | 63.5% (54/85) | 77.6% (66/85) | 100.0% (85/85) |

## Per-site success rate

| Site | Split | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- | --- |
| zh-wikipedia | core | 44.4% (4/9) | 88.9% (8/9) | 100.0% (9/9) |
| mdn-zh | core | 22.2% (2/9) | 22.2% (2/9) | 100.0% (9/9) |
| runoob | core | 100.0% (9/9) | 100.0% (9/9) | 100.0% (9/9) |
| vue-cn | core | 88.9% (8/9) | 88.9% (8/9) | 88.9% (8/9) |
| react-zh | held-out | 100.0% (9/9) | 100.0% (9/9) | 100.0% (9/9) |
| python-zh | held-out | 100.0% (9/9) | 100.0% (9/9) | 100.0% (9/9) |
| todomvc | core | 50.0% (6/12) | 66.7% (8/12) | 83.3% (10/12) |
| books-toscrape | core | 50.0% (5/10) | 80.0% (8/10) | 100.0% (10/10) |
| demoblaze | core | 100.0% (11/11) | 100.0% (11/11) | 100.0% (11/11) |
| the-internet | core | 45.5% (5/11) | 63.6% (7/11) | 90.9% (10/11) |
| datatables | held-out | 60.0% (6/10) | 90.0% (9/10) | 100.0% (10/10) |
| expandtesting | held-out | 54.5% (6/11) | 63.6% (7/11) | 90.9% (10/11) |
| wikipedia | core | 45.5% (5/11) | 81.8% (9/11) | 100.0% (11/11) |
| mdn | core | 36.4% (4/11) | 36.4% (4/11) | 100.0% (11/11) |
| github | core | 54.5% (6/11) | 72.7% (8/11) | 100.0% (11/11) |
| hacker-news | core | 27.3% (3/11) | 54.5% (6/11) | 100.0% (11/11) |
| playwright-docs | core | 54.5% (6/11) | 81.8% (9/11) | 100.0% (11/11) |
| python-docs | held-out | 100.0% (10/10) | 100.0% (10/10) | 100.0% (10/10) |
| react-dev | held-out | 100.0% (10/10) | 100.0% (10/10) | 100.0% (10/10) |
| typescript | held-out | 100.0% (10/10) | 100.0% (10/10) | 100.0% (10/10) |

## Per-category success rate

| Category | without-vtb-naive | without-vtb-heuristic | with-vtb |
| --- | --- | --- | --- |
| clean-en | 91.5% (54/59) | 93.2% (55/59) | 96.6% (57/59) |
| colloquial-zh | 56.1% (23/41) | 82.9% (34/41) | 97.6% (40/41) |
| code-switched | 50.0% (10/20) | 90.0% (18/20) | 100.0% (20/20) |
| asr-noise | 45.0% (18/40) | 45.0% (18/40) | 100.0% (40/40) |
| multi-turn-chain | 40.0% (8/20) | 70.0% (14/20) | 90.0% (18/20) |
| safety-streaming | 87.5% (21/24) | 91.7% (22/24) | 100.0% (24/24) |

## Top with-vtb real-world failure buckets

| Bucket | Count | Root cause | Examples |
| --- | --- | --- | --- |
| matcher-low_confidence | 2 | Matcher confidence stayed below the execute threshold on the live page. | expandtesting:chain-form-nav, the-internet:chain-login-fill |
| matcher-ambiguous_duplicate_name | 2 | Duplicate accessible names on the live page failed closed. | todomvc:toggle-seeded, todomvc:zh-check |
| navigation-or-link | 1 | The spoken command did not reach the expected live URL. | vue-cn:click-docs |

## Honest with-vtb misses

- expandtesting:chain-form-nav [matcher-low_confidence]: step 4: expected #validationCustom01=Bob, got (empty)
- the-internet:chain-login-fill [matcher-low_confidence]: step 4: expected url to include /dropdown, got https://the-internet.herokuapp.com/login; step 4: expected body to include any of [Dropdown]
- todomvc:toggle-seeded [matcher-ambiguous_duplicate_name]: expected todo Buy milk completed=true, got false
- todomvc:zh-check [matcher-ambiguous_duplicate_name]: expected todo Buy milk completed=true, got false
- vue-cn:click-docs [navigation-or-link]: expected url to include /guide, got https://cn.vuejs.org/

These Phase 14A numbers are the honest pre-upgrade baseline on the expanded live-website corpus. Product upgrades belong in Phase 14B and must not be site-specific benchmark hacks.
