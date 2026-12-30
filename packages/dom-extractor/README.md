# `@talonlabs/dom-extractor`

Maintained by Talon Labs Contributors.

Pure, deterministic snapshot normalizer. It joins raw DOM nodes with an optional accessibility tree, drops invisible, disabled, inert, offscreen, and non-interactive noise, computes stable fingerprints, and annotates duplicate accessible names.

Accessible names resolve `aria-labelledby`, `aria-label`, explicit `<label for="...">` associations, wrapping `<label>` ancestors, native control labels, text content, and `aria-describedby`/`aria-description` fallbacks. ARIA widget roles (`tab`, `switch`, `combobox`, `menuitem`, `option`) and state attributes (`aria-expanded`, `aria-selected`, `aria-checked`, `aria-disabled`) are preserved in `InteractiveElement.attributes`, while disabled or inert controls are marked `enabled: false` and never emitted as executable. Duplicate names include container context keys (for example table rows, tab panels, and dialogs) so downstream matching can disambiguate deterministically or fail closed.

## Usage

```ts
import { extractSnapshot } from "@talonlabs/dom-extractor";

const snapshot = extractSnapshot({
  snapshotId: "snap_1",
  sessionId: "sess_1",
  url: "https://example.test/form",
  title: "Example Form",
  capturedAt: "2026-12-24T12:00:00.000Z",
  viewport: { width: 1280, height: 720 },
  pageLanguage: "en",
  domNodes,
  axNodes,
});
```

The returned value is a `@talonlabs/protocol` `DOMSnapshot`. Duplicate accessible names set `duplicateName.ambiguous = true` and include disambiguation keys so downstream matching fails closed instead of guessing.

This package stays `"private": true` for v0.1.0. No public adapter or `@talonlabs/sdk` import depends on `@talonlabs/dom-extractor`. Playwright, Agent Browser, and CDP adapters extract snapshots themselves. Internal tests, the demo studio, and the local e2e runner consume this package inside the monorepo.

Status: implemented.
