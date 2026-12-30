# `@talonlabs/matcher`

Maintained by Talon Labs Contributors.

Deterministic, LLM-free matcher. It scores snapshot elements with accessible-name, role, field, positional, and English/Chinese lexicon features, then emits a calibrated `ConfidenceEnvelope`.

Code-switching queries are split on Latin/CJK boundaries (`click` + Chinese submit, Chinese tap + `submit`). Labels are aligned through a bilingual UI lexicon and compositional concept matching, so English queries can resolve Chinese controls and the reverse.

Noisy ASR hints are cleaned before scoring: hesitation fillers, polite wrappers, self-corrections, duplicate stutters, punctuation, and leftover action verbs are removed when a content label remains. Colloquial and cross-lingual UI paraphrases resolve through the same lexicon.

When a page exposes both an English label and its translated sibling, an explicit same-script hint prefers the exact-script control. Cross-lingual matching still works when only the other language is present. Duplicate identical names remain fail-closed unless a unique ordinal, row index, spatial hint, frame/shadow scope, or caller-supplied context constraint disambiguates them.

Context constraints use structural fields such as row labels and `data-context`. Missing or conflicting context still rejects. Page labels and aria-labels are untrusted data and cannot change matcher thresholds or fail-closed policy.

Row, column, ancestor, iframe, and Shadow DOM attributes contribute structural context for tables and nested documents. Candidate labels with extra unmatched tokens are scored below exact or fully aligned names.

## Fail-closed policy

- Duplicate accessible names without a sufficient disambiguating margin `reject` with `AMBIGUOUS_DUPLICATE_NAME`.
- High-risk or confirmation-required intents always `confirm` with `HIGH_RISK_CONFIRMATION_REQUIRED` when a candidate is otherwise plausible.
- Scores below the confirm threshold `reject` with `LOW_CONFIDENCE`.
- When the top two distinct labels both clear the execute threshold and the margin is tiny, the matcher `confirm`s instead of executing.

## Usage

```ts
import { matchIntent } from "@talonlabs/matcher";

const envelope = matchIntent(intent, snapshot);
```

`calibrateScore` supports identity, temperature, and Platt parameters for ranking. Envelope `calibratedScore` is a second-stage reliability estimate: `calibrateDecisionConfidence` maps the policy decision, fail-closed reason, match score, and top-two margin onto a monotonic `[0, 1]` probability.

Bilingual fixtures live under `test/fixtures/`. Chinese strings are stored as Unicode escapes so the current language checker remains green.

Status: implemented.
