# `@talonlabs/feedback`

Maintained by Talon Labs Contributors.

Bilingual spoken and structured UI feedback after confidence-gated browser actions.

## Public surface

- `FeedbackGenerator` — converts `ConfidenceEnvelope` and `ActionResult` into spoken + UI feedback in `en`, `zh`, or `mixed`.
- `InMemorySpeechOutputQueue` — cancelable speech queue. `flush()` drops pending and current prompts on barge-in.

## Decision mapping

| Input | Feedback |
| --- | --- |
| `execute` success | Short confirmation of the completed action |
| `confirm` (high risk) | Spoken high-risk confirmation of the selected action and target only |
| `confirm` (medium confidence or close candidates) | Spoken disambiguation prompt listing the top 2 candidates |
| `reject` / action error | Fail-closed explanation plus a recovery suggestion |

Low confidence, duplicate accessible names, missing elements, timeouts, and aborted barge-in turns never report success.

## Tests

```bash
npx vitest run packages/feedback
```
