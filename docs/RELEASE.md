# Release checklist for v0.1.0

This document is the release checklist for the public `@talonlabs/*` packages. Do not run `npm publish` from CI or from an unattended agent. A human maintainer publishes only after every verification command below is green. Developer-facing narrative notes live in [RELEASE_NOTES_v0.1.0.md](./RELEASE_NOTES_v0.1.0.md). Public package `repository` / `homepage` / `bugs` URLs and the npm scope use the neutral GitHub organization [`talonlabs`](https://github.com/talonlabs/vtb-middleware).

## Public packages

These 10 packages are publish-ready at `version: "0.1.0"`, `license: "MIT"`, and `publishConfig.access: "public"`:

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

`@talonlabs/dom-extractor` stays `"private": true`. No public adapter or `@talonlabs/sdk` import depends on it. Playwright, Agent Browser, and CDP adapters extract snapshots themselves. The extractor is used by internal tests, the demo studio, and the local e2e runner, and those consumers stay inside the monorepo.

The repository root, `evals/*`, `examples/*`, and `tools/*` are not published to npm; only the 10 public packages listed above are.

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

`@talonlabs/core` depends on `@talonlabs/protocol` and `@talonlabs/adapter-spi`. `@talonlabs/sdk` depends on every other public package.

## Pre-publish verification

From the repository root:

```bash
npm ci
npm run typecheck
npm run check:boundary
npm run check:language
npm run check:pack
npm run check:install-smoke
npm test
npm run quickstart
npm -w @talonlabs/evals run eval:cold-start -- --check-gates
npm -w @talonlabs/evals run eval:complex-dom -- --check-gates
npm -w @talonlabs/evals run eval:asr-stress -- --check-gates
npm -w @talonlabs/evals run eval:e2e-runtime -- --check-gates
```

`npm run check:pack` inspects `npm pack --dry-run` output for compiled entrypoints and forbidden clutter.

`npm run check:install-smoke` packs the public tarballs, installs them into a fresh Node ESM project outside the monorepo, and runs a plain `node` consumer against `@talonlabs/sdk` and `@talonlabs/voice-io`.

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
```

After publishing, install `@talonlabs/sdk@0.1.0` in a clean project and repeat the consumer flow from `scripts/check-install-smoke.mjs`.
