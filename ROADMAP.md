# Roadmap

Phases are sequential at the contract boundary and parallel inside a phase once ownership is exclusive.

## P0 — Monorepo bootstrap, contract freeze, adapter SPI

**Status:** complete when Phase 0 acceptance commands pass.

Dependencies: none.

Deliverables:

- TypeScript strict workspace, boundary check, language check
- `@talonlabs/protocol` `schemaVersion` `1.0.0`
- `@talonlabs/adapter-spi` with mock adapter and conformance suite
- Reserved directories for Bot A-F

Acceptance gates:

- `npm run typecheck` reports 0 errors
- `npm test` reports 0 failures
- Boundary negative test catches closed-source imports from open-source packages
- Protocol tests cover valid payloads, invalid rejection, bilingual fixtures, and schema compatibility
- Adapter conformance suite passes on `MockBrowserAdapter`

## P1 — Perception, matching, and first adapters

Dependencies: P0 contracts and SPI.

Parallel work:

- Bot B: DOM extractor and matcher
- Bot C: Playwright and Agent Browser adapters
- Bot D: voice I/O ingest and barge-in plumbing

Acceptance gates:

- Duplicate-name snapshots emit `AMBIGUOUS_DUPLICATE_NAME` and never `execute`
- Matcher top-1 accuracy >= 0.90 on the English fixture set and >= 0.85 on the mixed fixture set
- Playwright and Agent Browser adapters pass `runAdapterConformanceSuite`
- Barge-in abort completes in <= 150 ms p95 on the mock and Playwright adapters

## P2 — Core pipeline and feedback

Dependencies: P1 matcher and at least one production adapter.

Parallel work:

- Bot A: `packages/core` orchestration of VoiceInput -> IntentIR -> match -> gated execute
- Bot D: spoken and textual feedback from `ActionResult`

Acceptance gates:

- End-to-end mock pipeline success rate >= 0.95 on unambiguous English commands
- 100% of high-risk intents take the `confirm` path
- ActionResult latency breakdown is populated on every completed turn
- Fail-closed rate on injected low-confidence cases = 1.00

## P3 — Synthetic cold start and black-box evals

Dependencies: P1 matcher outputs and P0 protocol fixtures.

Owner: Bot E, with fixture review from Bot B.

Acceptance gates:

- Synthetic generator emits >= 1,000 labeled cases covering `en`, `zh`, and `mixed`
- Eval harness reports accuracy, fail-closed precision, confirmation rate, and p95 latency
- Mixed code-switching slice is at least 20% of the synthetic set
- No eval fixture stores raw passwords, tokens, card numbers, emails, or phone numbers

## P4 — Closed-source orchestration, models, and session learning

Dependencies: P2 pipeline contracts and P3 eval baseline.

Owner: Bot F. Imports limited to `@talonlabs/protocol`.

Acceptance gates:

- Orchestrator completes a session using protocol payloads only
- Telemetry rejects unredacted PII in 100% of contract tests
- Learning consumes correction, retry, and cancel signals
- Boundary check remains green with private packages present

## P5 — Hardening and third-party adapters

Dependencies: P2-P4.

Acceptance gates:

- At least one additional adapter beyond Playwright and Agent Browser passes the conformance suite
- Cross-lingual match accuracy >= 0.80 on the held-out mixed set
- p95 end-to-end latency <= 800 ms on the reference adapter excluding model time, or a documented model budget if model time is included
- Schema compatibility tests remain green for every `1.x` reader

## P6 — Local MCP server and v0.2.0 packaging

Dependencies: P2 core pipeline, P5 adapters, and frozen protocol `schemaVersion` `1.0.0`.

Owner: Bot G for `packages/mcp/` and `examples/mcp-agent/`. Packaging, boundary checks, and release docs stay with Bot A.

Deliverables:

- `@talonlabs/mcp` stdio server with `vtb_observe`, `vtb_act`, `vtb_status`, and `vtb_cancel`
- Out-of-band approval, origin allowlists, and adapter navigation guards
- Bundled `--demo`, `--doctor`, and `examples/mcp-agent`
- Packaging, isolated tarball smoke coverage for `talon-mcp`, and public export verification for 11 packages

Acceptance gates:

- `talon-mcp --demo` lists the four tools over MCP stdio and keeps stdout limited to JSON-RPC
- High-risk MCP actions never execute without out-of-band approval
- Open-source directories never import closed-source modules, closed-source packages never import `@talonlabs/mcp`, and adapter implementations never import each other
- `npm run check:pack` and `npm run check:install-smoke` include `@talonlabs/mcp`
- Public export omits closed-source trees and the local demo studio, then still typechecks and tests

## Dependency summary

```
P0 contracts + SPI
 ├── P1 matcher + adapters + voice I/O
 │    └── P2 core pipeline + feedback
 │         ├── P3 synth + evals
 │         └── P4 private orchestrator / models / learning
 ├── P5 extra adapters and hardening (after P2, uses P3/P4 metrics)
 └── P6 local MCP server and v0.2.0 packaging
```
