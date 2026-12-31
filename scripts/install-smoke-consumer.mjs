import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createVoiceBrowser } from "@talonlabs/sdk";
import { DeepgramAsrProvider, HttpTtsProvider } from "@talonlabs/voice-io";

const require = createRequire(import.meta.url);
const consumerRoot = dirname(fileURLToPath(import.meta.url));
const ZH_CLICK_SUBMIT = "\u70b9\u51fb\u63d0\u4ea4";
const PUBLIC_PACKAGES = [
  "@talonlabs/protocol",
  "@talonlabs/adapter-spi",
  "@talonlabs/core",
  "@talonlabs/matcher",
  "@talonlabs/feedback",
  "@talonlabs/voice-io",
  "@talonlabs/adapter-playwright",
  "@talonlabs/adapter-agent-browser",
  "@talonlabs/adapter-cdp",
  "@talonlabs/sdk",
  "@talonlabs/mcp",
];

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function installedManifest(name) {
  const packageDir = join(consumerRoot, "node_modules", ...name.split("/"));
  const resolvedDir = realpathSync(packageDir);
  const nodeModulesRoot = realpathSync(join(consumerRoot, "node_modules"));
  assert(
    resolvedDir === nodeModulesRoot || resolvedDir.startsWith(`${nodeModulesRoot}${sep}`),
    `${name} resolved outside the isolated consumer: ${resolvedDir}`,
  );
  const manifest = JSON.parse(readFileSync(join(resolvedDir, "package.json"), "utf8"));
  assert(manifest.version === "0.3.0", `${name} version is ${manifest.version}`);
  require.resolve(name);
  return manifest;
}

for (const name of PUBLIC_PACKAGES) {
  installedManifest(name);
}

const asr = new DeepgramAsrProvider({ apiKey: "smoke-test-key", language: "multi" });
const tts = new HttpTtsProvider({
  apiKey: "smoke-test-key",
  fetchImpl: async () => {
    throw new Error("HTTP TTS must stay idle during the install smoke test.");
  },
});
assert(asr.id === "deepgram-asr", "DeepgramAsrProvider id mismatch");
assert(tts.id === "http-tts", "HttpTtsProvider id mismatch");

const browser = await createVoiceBrowser({ sessionId: "sess_install_smoke" });
let executeCount = 0;
const originalExecute = browser.adapter.executeAction.bind(browser.adapter);
browser.adapter.executeAction = async (action, options) => {
  executeCount += 1;
  return originalExecute(action, options);
};

try {
  const english = await browser.speak("click Submit");
  assert(english.state === "completed", `English speak() did not complete: ${english.state}`);
  assert(english.result?.success === true, "English speak() did not execute");

  const chinese = await browser.speak(ZH_CLICK_SUBMIT);
  assert(chinese.state === "completed", `Chinese speak() did not complete: ${chinese.state}`);
  assert(chinese.result?.success === true, "Chinese speak() did not execute");

  let turnStarts = 0;
  const stream = browser.createStream({
    onTurnStart: () => {
      turnStarts += 1;
    },
  });
  const executionsBeforePartial = executeCount;
  const turnsBeforePartial = browser.getSessionState().turnCount;
  await stream.pushPartial("click");
  await stream.pushPartial("click Submit");
  assert(turnStarts === 0, "pushPartial executed a browser turn");
  assert(executeCount === executionsBeforePartial, "pushPartial executed an adapter action");
  assert(
    browser.getSessionState().turnCount === turnsBeforePartial,
    "pushPartial incremented the session turn count",
  );
  assert(browser.getState() !== "executing", "pushPartial left the runtime executing");

  const streamed = await stream.pushFinal("click Submit");
  assert(streamed.state === "completed", `pushFinal did not complete: ${streamed.state}`);
  assert(streamed.result?.success === true, "pushFinal did not execute");
  assert(turnStarts === 1, `pushFinal turn start count is ${turnStarts}`);

  await stream.interrupt();
  await stream.close();

  const executionsBeforeDelete = executeCount;
  const pending = await browser.speak("click Delete");
  assert(pending.state === "awaiting_confirmation", "Delete did not pause for confirmation");
  assert(pending.result === null, "Delete executed before confirmation");
  assert(executeCount === executionsBeforeDelete, "Delete executed before confirmation");
  const canceled = await browser.cancel();
  assert(canceled.state === "canceled", `Delete cancel did not cancel: ${canceled.state}`);
  assert(canceled.result?.success !== true, "Delete cancel executed an action");
  assert(executeCount === executionsBeforeDelete, "Delete cancel executed an adapter action");

  const pendingAgain = await browser.speak("click Delete");
  assert(pendingAgain.state === "awaiting_confirmation", "Second Delete did not pause");
  assert(executeCount === executionsBeforeDelete, "Second Delete executed before confirmation");
  const confirmed = await browser.confirm();
  assert(confirmed.state === "completed", `Delete confirm did not complete: ${confirmed.state}`);
  assert(confirmed.result?.success === true, "Delete confirm did not execute");
  assert(executeCount === executionsBeforeDelete + 1, "Delete confirm did not execute exactly once");
} finally {
  await browser.close();
}

console.log("Isolated tarball consumer smoke test passed.");
