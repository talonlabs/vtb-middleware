import { createVoiceBrowser, type AdapterPreset } from "@talonlabs/sdk";

const ZH_CLICK_SUBMIT = "\u70b9\u51fb\u63d0\u4ea4";
const MIXED_TYPE_EMAIL = "\u5728 Email \u6846\u91cc\u8f93\u5165 hello";

export interface QuickstartResult {
  adapterId: string;
  englishClick: string;
  chineseClick: string;
  mixedType: string;
  highRiskPending: string;
  highRiskCanceled: string;
  highRiskConfirmed: string;
}

function parseAdapter(argv: string[]): AdapterPreset | undefined {
  const flag = argv.find((item) => item.startsWith("--adapter="));
  if (!flag) {
    return undefined;
  }
  const value = flag.slice("--adapter=".length);
  if (value === "mock" || value === "playwright" || value === "agent-browser" || value === "cdp") {
    return value;
  }
  throw new Error(`Unknown adapter preset: ${value}`);
}

export async function runQuickstart(
  adapter: AdapterPreset = "mock",
): Promise<QuickstartResult> {
  const browser = await createVoiceBrowser({
    adapter,
    sessionId: "sess_quickstart",
  });

  try {
    const english = await browser.speak("click Submit");
    const chinese = await browser.speak(ZH_CLICK_SUBMIT);
    const mixed = await browser.speak(MIXED_TYPE_EMAIL);

    const pending = await browser.speak("click Delete");
    const canceled = await browser.cancel();

    const pendingAgain = await browser.speak("click Delete");
    const confirmed = await browser.confirm();

    return {
      adapterId: browser.adapterId,
      englishClick: english.state,
      chineseClick: chinese.state,
      mixedType: mixed.state,
      highRiskPending: pending.state,
      highRiskCanceled: canceled.state,
      highRiskConfirmed: pendingAgain.confirmationRequired ? confirmed.state : pendingAgain.state,
    };
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const adapter = parseAdapter(process.argv.slice(2)) ?? "mock";
  if (adapter !== "mock") {
    console.log(
      `Using adapter preset "${adapter}". This requires the matching browser runtime to be available.`,
    );
  } else {
    console.log("Using the mock adapter. No browser install is required.");
  }

  const result = await runQuickstart(adapter);
  console.log(JSON.stringify(result, null, 2));
  console.log("");
  console.log("Switch adapters with:");
  console.log("  npx tsx examples/quickstart/index.ts --adapter=playwright");
  console.log("  npx tsx examples/quickstart/index.ts --adapter=agent-browser");
  console.log("  npx tsx examples/quickstart/index.ts --adapter=cdp");
}

const isDirectRun = process.argv[1]?.includes("examples/quickstart");
if (isDirectRun) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
