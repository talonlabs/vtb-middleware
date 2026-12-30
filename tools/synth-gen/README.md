# `@talonlabs/synth-gen`

Maintained by Talon Labs Contributors.

Deterministic, seeded generator for bilingual cold-start samples. Each sample conforms to `@talonlabs/protocol` and includes a `VoiceInput`, `DOMSnapshot`, expected `IntentIR`, and a gold target element or fail-closed decision.

## Coverage

- Task categories: navigation, form filling, filtering/sorting, multi-step confirmation
- Language modes: English (`en`), Chinese (`zh`), and code-switching (`mixed`)
- Cross-lingual cases where the utterance language differs from DOM labels
- At least 20% negative or adversarial samples:
  - duplicate accessible-name decoys (`AMBIGUOUS_DUPLICATE_NAME`)
  - missing targets (`NO_CANDIDATE`)
  - unexecutable targets (`SAFETY_POLICY_BLOCK`)
  - high-risk actions that require confirmation (`HIGH_RISK_CONFIRMATION_REQUIRED`)

Default output is 720 labeled samples. The same seed and count always produce the same JSONL.

Chinese strings live only in `fixtures/`.

## Complex DOM stress suite

`generateComplexDomDataset` emits bilingual snapshots for five real-world failure modes: dynamic data tables, modal occlusion, multi-step wizards, iframe/shadow boundaries, and hidden or disabled decoys. At least 20% of samples are adversarial negatives covering ambiguous rows, occluded-only targets, disabled-only targets, and high-risk deletes.

```ts
import { generateComplexDomDataset, serializeDatasetJsonl } from "@talonlabs/synth-gen";

const dataset = generateComplexDomDataset({ seed: 42, count: 600 });
const jsonl = serializeDatasetJsonl(dataset);
```

## Messy ASR and colloquial paraphrase stress suite

`generateAsrStressDataset` emits 1,000 bilingual DOM tasks whose `IntentIR` target hints carry real-speech noise: ASR punctuation and whitespace, colloquial paraphrases, hesitation fillers, and code-switching or cross-lingual queries. At least 20% of samples are adversarial negatives covering out-of-scope chatter, nonexistent controls, duplicate buttons, unexecutable controls, and high-risk destructive or payment actions.

```ts
import { generateAsrStressDataset, serializeDatasetJsonl } from "@talonlabs/synth-gen";

const dataset = generateAsrStressDataset({ seed: 42, count: 1000 });
const jsonl = serializeDatasetJsonl(dataset);
```

## Programmatic API

```ts
import { generateColdStartDataset, serializeDatasetJsonl } from "@talonlabs/synth-gen";

const dataset = generateColdStartDataset({ seed: 42, count: 720 });
const jsonl = serializeDatasetJsonl(dataset);
```

## CLI

```bash
npm run generate --workspace=@talonlabs/synth-gen -- --seed 42 --count 720 --out cold-start.jsonl
```

Flags:

- `--seed` integer seed (default `1`)
- `--count` sample count (default `720`)
- `--out` optional output path; stdout is used when omitted
