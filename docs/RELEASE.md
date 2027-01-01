# Release checklist for v0.3.0

This document is the release checklist for the public `@talonlabs/*` packages. Do not run `npm publish` from CI or from an unattended agent. A human maintainer publishes only after every verification command below is green. Developer-facing narrative notes for the previous public cut live in [RELEASE_NOTES_v0.1.0.md](./RELEASE_NOTES_v0.1.0.md). Public package `repository` / `homepage` / `bugs` URLs and the npm scope use the neutral GitHub organization [`talonlabs`](https://github.com/talonlabs/vtb-middleware).

All 11 public workspace packages are aligned at `version: "0.3.0"`. Keep every public package on the same version so `npm run check:pack` and `npm run check:install-smoke` stay green.

## Public packages

These 11 packages are publish-ready at `license: "MIT"` and `publishConfig.access: "public"`:

1. `@talonlabs/protocol`
2. `@talonlabs/adapter-spi`
3. `@talonlabs/voice-io`
4. `@talonlabs/feedback`
5. `@talonlabs/matcher`
6. `@talonlabs/core`
7. `@talonlabs/adapter-playwright`
8. `@talonlabs/adapter-agent-browser`
9. `@talonlabs/adapter-cdp`
10. `@talonlabs/sdk`
11. `@talonlabs/mcp`

`@talonlabs/dom-extractor` stays `"private": true`. No public adapter, `@talonlabs/sdk`, or `@talonlabs/mcp` import depends on it. Playwright, Agent Browser, and CDP adapters extract snapshots themselves. The extractor is used by internal tests, the demo studio, and the local e2e runner, and those consumers stay inside the monorepo.

The repository root, `evals/*`, `examples/*`, and `tools/*` are not published to npm; only the 11 public packages listed above are.

## Topological publish order

Publish in this order so every `@talonlabs/*` dependency already exists on the registry:

1. `@talonlabs/protocol`
2. `@talonlabs/adapter-spi`
3. `@talonlabs/voice-io`
4. `@talonlabs/feedback`
5. `@talonlabs/matcher`
6. `@talonlabs/core`
7. `@talonlabs/adapter-playwright`
8. `@talonlabs/adapter-agent-browser`
9. `@talonlabs/adapter-cdp`
10. `@talonlabs/sdk`
11. `@talonlabs/mcp`

`@talonlabs/core` depends on `@talonlabs/protocol` and `@talonlabs/adapter-spi`. `@talonlabs/sdk` depends on every other public package except `@talonlabs/mcp`. `@talonlabs/mcp` depends on protocol, core, matcher, voice-io, adapter-spi, and the three production adapters, and it is published last.

## Pre-publish verification

From the repository root:

```bash
npm ci
npm run typecheck
npm run check:boundary
npm run check:language
npm run check:pack
npm run check:install-smoke
npm run check:mcp-npx
npm test
npm run quickstart
npm -w @talonlabs/evals run eval:cold-start -- --check-gates
npm -w @talonlabs/evals run eval:complex-dom -- --check-gates
npm -w @talonlabs/evals run eval:asr-stress -- --check-gates
npm -w @talonlabs/evals run eval:e2e-runtime -- --check-gates
```

`npm run check:pack` inspects `npm pack --dry-run` output for compiled entrypoints and forbidden clutter. It also requires the `talon-mcp` binary on `@talonlabs/mcp`.

`npm run check:install-smoke` packs the public tarballs, installs them into a fresh Node ESM project outside the monorepo, runs a plain `node` consumer against `@talonlabs/sdk` and `@talonlabs/voice-io`, then spawns the installed `talon-mcp --demo` binary through a real MCP stdio client. That consumer lists `vtb_observe`, `vtb_act`, `vtb_status`, and `vtb_cancel`, runs observe plus a safe act, and verifies stdout contains only MCP JSON-RPC traffic.

`npm run check:mcp-npx` scans user-facing docs and launch fallbacks for broken `npx` commands, then runs `npx -y -p <packed-tarball> talon-mcp --doctor` and `talon-playwright-export` from a clean directory.

## Publish commands

A maintainer with npm credentials runs these only after the checklist is green. This repository never publishes from CI.

```bash
npm run build
npm publish --workspace @talonlabs/protocol --access public
npm publish --workspace @talonlabs/adapter-spi --access public
npm publish --workspace @talonlabs/voice-io --access public
npm publish --workspace @talonlabs/feedback --access public
npm publish --workspace @talonlabs/matcher --access public
npm publish --workspace @talonlabs/core --access public
npm publish --workspace @talonlabs/adapter-playwright --access public
npm publish --workspace @talonlabs/adapter-agent-browser --access public
npm publish --workspace @talonlabs/adapter-cdp --access public
npm publish --workspace @talonlabs/sdk --access public
npm publish --workspace @talonlabs/mcp --access public
```

After publishing, install `@talonlabs/sdk` and `@talonlabs/mcp` in a clean project and repeat the consumer flow from `scripts/check-install-smoke.mjs`.
