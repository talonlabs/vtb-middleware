import {
  EN_CLICK_CHECKOUT,
  EN_CLICK_SEARCH,
  EN_TYPE_QUERY,
  MIXED_CLICK_SEARCH,
  ZH_CLICK_SEARCH,
} from "./app/labels.ts";
import { createE2eSession, detectChromium } from "./pipeline/session.ts";

async function runAdapter(adapter: "playwright" | "agent-browser"): Promise<void> {
  const session = await createE2eSession({ adapter, driver: "mock", sessionId: `cli_${adapter}` });
  try {
    const typed = await session.speak(EN_TYPE_QUERY);
    const searched = await session.speak(EN_CLICK_SEARCH);
    const zh = await session.speak(ZH_CLICK_SEARCH);
    const mixed = await session.speak(MIXED_CLICK_SEARCH);
    const checkout = await session.speak(EN_CLICK_CHECKOUT);
    console.log(
      JSON.stringify(
        {
          adapter,
          typed: typed.state,
          searched: searched.state,
          zh: zh.state,
          mixed: mixed.state,
          checkout: checkout.state,
          confirmationRequired: checkout.confirmationRequired,
          status: await session.readStatus(),
        },
        null,
        2,
      ),
    );
  } finally {
    await session.close();
  }
}

async function main(): Promise<void> {
  const chromium = await detectChromium();
  console.log(`Chromium available: ${chromium.chromiumBinary} (${chromium.reason})`);
  await runAdapter("playwright");
  await runAdapter("agent-browser");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
