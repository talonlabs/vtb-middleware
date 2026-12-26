# Quickstart

This example runs `@talonlabs/sdk` end to end. It defaults to the mock adapter, so it works immediately after `npm install` with no Playwright, Chrome, or Agent Browser setup.

## Run

From the repository root:

```bash
npm install
npx tsx examples/quickstart/index.ts
```

The script clicks Submit in English, clicks Submit in Chinese, types into Email with a code-switched utterance, then shows high-risk Delete confirmation: cancel first, then confirm.

Expected mock states:

- English click: `completed`
- Chinese click: `completed`
- Mixed type: `completed`
- Delete before confirmation: `awaiting_confirmation`
- Cancel: `canceled`
- Confirm: `completed`

## Switch adapters

The same facade accepts production presets. Those paths need the corresponding browser runtime:

```bash
npx tsx examples/quickstart/index.ts --adapter=playwright
npx tsx examples/quickstart/index.ts --adapter=agent-browser
npx tsx examples/quickstart/index.ts --adapter=cdp
```

Equivalent application code:

```ts
import { createVoiceBrowser } from "@talonlabs/sdk";

const mock = await createVoiceBrowser({ adapter: "mock" });
const playwright = await createVoiceBrowser({ adapter: "playwright" });
const agentBrowser = await createVoiceBrowser({ adapter: "agent-browser" });
const cdp = await createVoiceBrowser({ adapter: "cdp" });
```

You can also pass a custom `BrowserAdapter` instance:

```ts
import { MockBrowserAdapter } from "@talonlabs/adapter-spi";
import { createVoiceBrowser } from "@talonlabs/sdk";

const adapter = new MockBrowserAdapter();
const browser = await createVoiceBrowser({ adapter });
```

Mock and custom adapters do not load optional browser packages.
