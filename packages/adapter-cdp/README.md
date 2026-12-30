# `@talonlabs/adapter-cdp`

Maintained by Talon Labs Contributors.

Production `BrowserAdapter` implementation backed directly by the Chrome DevTools Protocol (CDP). It does not depend on Playwright or any browser automation package. The adapter speaks CDP JSON messages over a WebSocket transport, dispatches mouse and keyboard input through `Input.*`, extracts interactive elements with `Runtime.evaluate`, and maps failures onto the shared `AdapterErrorCode` taxonomy. Optional `setNavigationGuard` blocks disallowed schemes, credential-bearing URLs, unlisted origins, redirects, and popups.

## Usage

```ts
import { CdpBrowserAdapter } from "@talonlabs/adapter-cdp";

const adapter = new CdpBrowserAdapter();
await adapter.connect({ sessionId: "sess_1", headless: true });
const snapshot = await adapter.captureSnapshot({ sessionId: "sess_1" });
await adapter.executeAction(
  { type: "click", fingerprint: snapshot.elements[0]!.fingerprint },
  { sessionId: "sess_1", intentId: "intent_1", actionId: "act_1" },
);
await adapter.disconnect();
```

`connect` accepts an `endpoint` (`ws://`, `wss://`, or an HTTP DevTools endpoint such as `http://127.0.0.1:9222`). When no endpoint is supplied, the adapter launches a local Chrome or Chromium executable with remote debugging enabled (`VTB_CHROME_PATH`, `CHROME_PATH`, `CHROMIUM_PATH`, or common platform install paths). Supply a custom `launch` function, an injected `page` implementing `CdpPageLike`, or an injected `transport` implementing `CdpTransport` for hermetic tests and specialized browsers.

```ts
import { CdpBrowserAdapter, WebSocketCdpTransport } from "@talonlabs/adapter-cdp";

const transport = await WebSocketCdpTransport.connect(
  "ws://127.0.0.1:9222/devtools/browser/<id>",
);
const adapter = new CdpBrowserAdapter({ transport });
```

## Behavior

- Snapshots emit `@talonlabs/protocol` `DOMSnapshot` documents with unique fingerprints and duplicate-name hints.
- Snapshots cover ARIA widget roles (`tab`, `switch`, `combobox`, `option`, `menuitem`) with their state attributes, and filter hidden, inert, offscreen, and disabled controls.
- `executeAction` supports `click`, `type`, `select`, `scroll`, `navigate`, and `screenshot`.
- Clicks scroll the target into view, verify the element is connected, enabled, visible, and receives the hit test at the click point, and then dispatch CDP mouse events. If another element would receive the click, the action fails with `ELEMENT_NOT_INTERACTABLE` instead of clicking a different element.
- Typing uses CDP `Input.insertText` and keyboard events to replace or append text; non-native controls are rejected with `ELEMENT_NOT_INTERACTABLE`.
- `select` uses native `<select>` option changes first and falls back to a uniquely matched ARIA option click for non-native comboboxes, failing closed if no option matches uniquely.
- Stale or detached elements are classified as retryable `ELEMENT_NOT_FOUND` failures. The adapter captures a fresh snapshot and re-locates only when the original identity (role, accessible name, and stable id/test id) matches unambiguously; missing, changed, or duplicate identities fail closed.
- CDP, transport, timeout, navigation, permission, and screenshot failures map onto `AdapterErrorCode` values.
- `AbortSignal` barge-in aborts in-flight operations and throws `ABORTED`.
- Capabilities are declared honestly: `supportsAbort` and `supportsScreenshot` are true, while `supportsMultipleTabs` and `supportsFrames` are false.

## Testing

The conformance suite in `test/conformance.test.ts` runs against an injectable in-memory `CdpPageLike`. `test/cdp-page.test.ts` covers CDP command mapping over a fake transport. `test/live-chromium.test.ts` launches a real local Chrome/Chromium when available and skips its live assertions only when no Chromium executable can launch, matching `tests/e2e/chromium-smoke.test.ts`.

The adapter must pass `runAdapterConformanceSuite` from `@talonlabs/adapter-spi`.
