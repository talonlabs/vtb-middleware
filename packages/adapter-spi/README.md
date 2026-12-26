# `@talonlabs/adapter-spi`

T-07 BrowserAdapter SPI. Playwright and Agent Browser are the first production adapters. Future adapters such as CDP Direct, Chrome Extension, Stagehand, and Browser Use plug in through capability declarations and the shared conformance suite.

## Interface

`BrowserAdapter` requires:

- `connect` / `disconnect`
- `getCapabilities`
- `captureSnapshot`
- `executeAction` for `click`, `type`, `select`, `scroll`, `navigate`, and `screenshot`
- `AbortSignal` cancellation for voice barge-in

## Conformance

```ts
import { runAdapterConformanceSuite } from "@talonlabs/adapter-spi/conformance";
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";

runAdapterConformanceSuite("mock", () => new MockBrowserAdapter());
```

Every first-party and third-party adapter must pass this suite before it is registered.
