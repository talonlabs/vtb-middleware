# `@talonlabs/adapter-agent-browser`

Maintained by Talon Labs Contributors.

Production `BrowserAdapter` that bridges Voice-to-Browser to the `agent-browser` CLI. Tests inject a session client so the conformance suite can run without launching Chrome. Production use shells out to `agent-browser --json` and maps ref-based accessibility snapshots onto `@talonlabs/protocol` `DOMSnapshot` documents.

## Usage

```ts
import { AgentBrowserAdapter } from "@talonlabs/adapter-agent-browser";

const adapter = new AgentBrowserAdapter();
await adapter.connect({ sessionId: "sess_1", headless: true });
const snapshot = await adapter.captureSnapshot({ sessionId: "sess_1" });
await adapter.executeAction(
  { type: "click", fingerprint: snapshot.elements[0]!.fingerprint },
  { sessionId: "sess_1", intentId: "intent_1", actionId: "act_1" },
);
await adapter.disconnect();
```

Inject `client` to supply a custom transport. Snapshot refs such as `@e1` are stored against protocol fingerprints and reused by `executeAction`. Snapshot payloads and text snapshots preserve ARIA widget roles and state attributes; disabled, inert, and hidden entries are marked non-executable. CLI and transport failures map onto `AdapterErrorCode`, stale or unknown refs trigger a fresh snapshot and unambiguous identity-checked re-locate (failing closed on mismatches or ambiguous matches), and `select` falls back to a uniquely matched ARIA option click for non-native comboboxes. `AbortSignal` barge-in cancels in-flight commands with `ABORTED`.

The adapter must pass `runAdapterConformanceSuite` from `@talonlabs/adapter-spi`.
