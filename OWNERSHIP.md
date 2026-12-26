# Directory ownership

Parallel tracks must not edit the same directory. Each bot owns the paths below and opens pull requests only against those paths. Shared contract changes go through Bot A and a protocol version bump.

| Bot | Track | Exclusive paths |
| --- | --- | --- |
| Bot A | Protocol maintenance and core pipeline | `packages/protocol/`, `packages/core/`, root `package.json`, `tsconfig*.json`, `vitest.config.ts`, `scripts/`, `.github/`, `README.md`, `ARCHITECTURE.md`, `OWNERSHIP.md`, `ROADMAP.md` |
| Bot B | Perception and matching | `packages/dom-extractor/`, `packages/matcher/` |
| Bot C | Browser adapters | `packages/adapter-spi/`, `packages/adapter-playwright/`, `packages/adapter-agent-browser/` |
| Bot D | Voice I/O and feedback | `packages/voice-io/`, `packages/feedback/` |
| Bot E | Synthetic data and evaluation | `tools/synth-gen/`, `evals/` |

## Rules

1. Do not edit another bot's exclusive paths.
2. Open-source packages must never import closed-source modules.
3. Closed-source consumers (outside this public tree) may import `@talonlabs/protocol` only.
4. Adapter implementations may import `@talonlabs/adapter-spi` and `@talonlabs/protocol`. They must not import each other.
5. After Phase 0, `packages/protocol` is frozen at `schemaVersion` `1.0.0`. Additive optional fields require Bot A review. Breaking changes require `2.0.0`.
6. After Phase 0, `packages/adapter-spi` changes that affect the conformance suite require Bot C review and a green run of every adapter suite.
7. Chinese text is allowed only in dedicated bilingual test fixtures under `packages/protocol/test/fixtures/` unless a later fixture directory is added to `scripts/check-language.ts` by Bot A.

## Phase 0 status

Phase 0 implemented `packages/protocol` and `packages/adapter-spi`. Remaining owned directories contain reserved stubs so Bot A through Bot E can start immediately without creating overlapping files.
