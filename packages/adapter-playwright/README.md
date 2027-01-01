# `@talonlabs/adapter-playwright`

Maintained by Talon Labs Contributors.

Production `BrowserAdapter` implementation backed by Playwright. The adapter accepts an injected Playwright `Page`, `BrowserContext`, or a lightweight Playwright-compatible page so unit and conformance tests can run without downloading Chromium. Real Playwright pages are supported through the same interface. If no driver is injected, `connect` attempts an optional `playwright` peer import. Optional `setNavigationGuard` blocks disallowed schemes, credential-bearing URLs, unlisted origins, redirects, and popups. On Chromium, the adapter launches an owned browser, reads that process's DevTools endpoint, and intercepts each navigation and redirect hop in flight through a browser CDP session. New popup targets stay paused until `Fetch.enable` succeeds, including synchronous multi-popup bursts, and a disallowed hop is failed with `BlockedByClient` before that origin is requested. An injected Chromium `Page` can use the same guard only when the caller also passes `cdpEndpoint` for that browser. If a navigation guard is installed on an injected Chromium page without `cdpEndpoint`, `connect` or `setNavigationGuard` fails closed instead of attaching to popups after navigation has already started. When attaching to an externally launched `chromium.launch()` browser, which disables Chrome's popup blocker and shares the browser with Playwright's internal CDP client, simultaneous multi-popup bursts (`window.open` loops) can race Playwright's internal CDP target resume. For strict burst-popup isolation, use `CdpBrowserAdapter` as the sole CDP client, or the default owned `PlaywrightBrowserAdapter` launch. Non-Chromium Playwright engines keep origin checks on Playwright routing and never prefetch or replay a request.

## Usage

```ts
import { PlaywrightBrowserAdapter } from "@talonlabs/adapter-playwright";

const adapter = new PlaywrightBrowserAdapter({ page, cdpEndpoint: "ws://127.0.0.1:9222/devtools/browser/<id>" });
await adapter.connect({ sessionId: "sess_1", headless: true });
const snapshot = await adapter.captureSnapshot({ sessionId: "sess_1" });
await adapter.executeAction(
  { type: "click", fingerprint: snapshot.elements[0]!.fingerprint },
  { sessionId: "sess_1", intentId: "intent_1", actionId: "act_1" },
);
await adapter.disconnect();
```

## Behavior

- Snapshots emit `@talonlabs/protocol` `DOMSnapshot` documents with unique fingerprints and duplicate-name hints.
- `executeAction` supports `click`, `type`, `select`, `scroll`, `navigate`, and `screenshot`.
- Playwright failures map onto `AdapterErrorCode` values such as `TIMEOUT`, `ELEMENT_NOT_FOUND`, and `NAVIGATION_FAILED`.
- Snapshots cover ARIA widget roles (`tab`, `switch`, `combobox`, `option`, `menuitem`) with their state attributes, and filter hidden, inert, offscreen, and disabled controls appropriately.
- Stale or detached-element failures trigger a fresh snapshot and re-locate only when the target identity (role, accessible name, and stable id/test id) matches unambiguously; missing, changed, or duplicate identities fail closed with `ELEMENT_NOT_FOUND` or `ELEMENT_NOT_INTERACTABLE`.
- `select` uses native `selectOption` first and falls back to a uniquely matched ARIA option click for non-native comboboxes, failing closed if no option matches uniquely.
- `AbortSignal` barge-in cancels in-flight work and throws `ABORTED`.

The adapter must pass `runAdapterConformanceSuite` from `@talonlabs/adapter-spi`.
