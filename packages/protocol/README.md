# `@talonlabs/protocol`

Frozen T-01 contracts for schema version `1.0.0`.

This package is the only open-source surface that external closed-source services may import. It exports TypeScript types, Zod runtime validators, fail-closed policy invariants, PII rejection rules, and JSON Schema documents.

## Contracts

- `VoiceInput`
- `IntentIR`
- `DOMSnapshot` and `InteractiveElement`
- `MatchCandidate` and `ConfidenceEnvelope`
- `ActionResult`
- `TelemetryEvent`

## Usage

```ts
import { parseVoiceInput, SCHEMA_VERSION } from "@talonlabs/protocol";

const input = parseVoiceInput(payload);
console.log(SCHEMA_VERSION, input.locale);
```

JSON Schema files live in `schemas/` and can be regenerated with `npm run export:schemas`.
