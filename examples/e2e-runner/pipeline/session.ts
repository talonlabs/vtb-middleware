import { AgentBrowserAdapter } from "@talonlabs/adapter-agent-browser";
import { PlaywrightBrowserAdapter } from "@talonlabs/adapter-playwright";
import type { BrowserAdapter } from "@talonlabs/adapter-spi";
import { VoiceBrowserRuntime, type TurnOutcome } from "@talonlabs/core";
import { extractSnapshot } from "@talonlabs/dom-extractor";
import type { DOMSnapshot, VoiceInput } from "@talonlabs/protocol";
import { MockAsrProvider, VoiceTurnController } from "@talonlabs/voice-io";
import { startTestAppServer, type TestAppServer } from "../app/server.ts";
import { createInitialPage, resetPage, type AppPageState } from "../app/model.ts";
import { DemoAgentBrowserClient } from "../adapters/fake-agent-browser.ts";
import { DemoPlaywrightPage } from "../adapters/fake-playwright-page.ts";
import {
  detectChromium,
  launchChromiumPage,
  PlaywrightAgentBrowserClient,
  type ChromiumAvailability,
} from "../adapters/chromium.ts";
import { htmlToRawCapture } from "../extract/html-to-raw.ts";
import { createPipelinePlugins, type PipelinePlugins } from "./plugins.ts";

export type AdapterKind = "playwright" | "agent-browser";
export type DriverKind = "mock" | "chromium";

export interface E2eSessionOptions {
  adapter: AdapterKind;
  driver?: DriverKind;
  sessionId?: string;
  actionDelayMs?: number;
}

export interface E2eSession {
  sessionId: string;
  adapterKind: AdapterKind;
  driver: DriverKind;
  appUrl: string;
  runtime: VoiceBrowserRuntime;
  plugins: PipelinePlugins;
  page: AppPageState;
  chromium: ChromiumAvailability | null;
  speak: (transcript: string) => Promise<TurnOutcome>;
  confirm: () => Promise<TurnOutcome>;
  decline: () => Promise<TurnOutcome>;
  retryLast: () => Promise<TurnOutcome>;
  rollback: () => Promise<void>;
  bargeInDuring: (transcript: string, interruptWith?: string) => Promise<TurnOutcome>;
  readStatus: () => Promise<string>;
  extractFromServer: () => Promise<DOMSnapshot>;
  close: () => Promise<void>;
}

export async function createE2eSession(options: E2eSessionOptions): Promise<E2eSession> {
  const sessionId = options.sessionId ?? `sess_${options.adapter}_${Date.now()}`;
  const server = await startTestAppServer();
  const driver = options.driver ?? "mock";
  const page = driver === "mock" ? server.page : createInitialPage(server.url);
  if (driver === "chromium") {
    page.url = server.url;
  }

  const chromium = driver === "chromium" ? await detectChromium() : null;
  if (driver === "chromium" && !chromium?.chromiumBinary) {
    await server.close();
    throw new Error(`Chromium driver requested but unavailable: ${chromium?.reason ?? "unknown"}`);
  }

  const adapter = await createAdapter({
    kind: options.adapter,
    driver,
    page,
    url: server.url,
    actionDelayMs: options.actionDelayMs ?? 0,
  });

  const plugins = createPipelinePlugins({ sessionId, page: server.page });
  const runtime = new VoiceBrowserRuntime({
    adapter: adapter.browser,
    intentNormalizer: plugins.intentNormalizer,
    elementMatcher: plugins.elementMatcher,
    feedbackSink: plugins.feedbackSink,
    telemetrySink: plugins.telemetrySink,
    telemetryEnabled: true,
    sessionId,
  });

  await runtime.connect();
  if (driver === "chromium") {
    await adapter.browser.executeAction(
      { type: "navigate", url: server.url },
      { sessionId, intentId: "intent_boot", actionId: "act_boot" },
    );
  } else {
    resetPage(server.page, server.url);
  }

  const asr = new MockAsrProvider({ id: `asr_${sessionId}` });
  const controller = new VoiceTurnController({ sessionId, asr });
  await controller.start();

  let lastTranscript: string | null = null;
  let lastFinal: VoiceInput | null = null;

  const collectFinal = async (transcript: string): Promise<VoiceInput> => {
    const received: VoiceInput[] = [];
    const unsubscribe = controller.onVoiceInput((input) => {
      received.push(input);
    });
    asr.emitPartial(transcript.slice(0, Math.max(1, Math.floor(transcript.length / 2))));
    asr.emitFinal(transcript);
    unsubscribe();
    const finalInput = [...received].reverse().find((input) => input.kind === "final");
    if (!finalInput) {
      throw new Error("Voice controller did not emit a final transcript.");
    }
    lastFinal = finalInput;
    lastTranscript = transcript;
    return finalInput;
  };

  const speak = async (transcript: string): Promise<TurnOutcome> => {
    const finalInput = await collectFinal(transcript);
    const outcome = await runtime.handleVoiceInput(finalInput);
    if (outcome.envelope) {
      try {
        plugins.orchestrator.recordDecision(outcome.envelope);
      } catch {
        // The matcher plugin already records the decision for planned turns.
      }
    }
    if (outcome.result) {
      try {
        plugins.orchestrator.recordResult(outcome.result);
      } catch {
        // Confirmation pauses before a result exists.
      }
    }
    return outcome;
  };

  const session: E2eSession = {
    sessionId,
    adapterKind: options.adapter,
    driver,
    appUrl: server.url,
    runtime,
    plugins,
    page: server.page,
    chromium,
    speak,
    confirm: async () => {
      const outcome = await runtime.confirm();
      if (outcome.result) {
        try {
          plugins.orchestrator.recordResult(outcome.result);
        } catch {
          // Ignore duplicate result recording.
        }
      }
      await syncMockPageFromBrowser(driver, adapter, server);
      return outcome;
    },
    decline: () => runtime.decline(),
    retryLast: async () => {
      if (!lastTranscript) {
        throw new Error("No previous utterance to retry.");
      }
      if (runtime.getState() === "awaiting_confirmation") {
        await runtime.decline();
      }
      return speak(lastTranscript);
    },
    rollback: async () => {
      if (runtime.getState() === "awaiting_confirmation") {
        await runtime.decline();
      } else if (runtime.getState() !== "idle") {
        await runtime.cancel("explicit_cancel");
      }
      if (driver === "chromium") {
        await adapter.browser.executeAction(
          { type: "navigate", url: server.url },
          { sessionId, intentId: "intent_rollback", actionId: "act_rollback" },
        );
      }
      resetPage(server.page, server.url);
    },
    bargeInDuring: async (transcript: string) => {
      const finalInput = await collectFinal(transcript);
      const pending = runtime.handleVoiceInput(finalInput);
      await waitForBusy(runtime);
      controller.setActivity({ actionActive: true, ttsActive: true });
      const bargeEvents: VoiceInput[] = [];
      const unsubscribe = controller.onVoiceInput((input) => {
        bargeEvents.push(input);
      });
      asr.emitPartial(transcript.slice(0, 2));
      unsubscribe();
      const barge = bargeEvents.find((input) => input.bargeIn.active);
      if (barge) {
        await runtime.handleVoiceInput(barge);
      } else {
        await runtime.cancel("user_speech");
      }
      return pending;
    },
    readStatus: async () => {
      if (driver === "chromium" && adapter.readStatus) {
        const status = await adapter.readStatus();
        server.page.status = status;
        return status;
      }
      return server.page.status;
    },
    extractFromServer: async () => {
      const response = await fetch(server.url);
      const html = await response.text();
      return extractSnapshot(
        htmlToRawCapture({
          html,
          sessionId,
          snapshotId: "snap_html",
          url: server.url,
        }),
      );
    },
    close: async () => {
      await controller.stop();
      await asr.close();
      await runtime.disconnect();
      await adapter.close();
      await server.close();
    },
  };

  void lastFinal;
  return session;
}

async function createAdapter(input: {
  kind: AdapterKind;
  driver: DriverKind;
  page: AppPageState;
  url: string;
  actionDelayMs: number;
}): Promise<{
  browser: BrowserAdapter;
  close: () => Promise<void>;
  readStatus?: () => Promise<string>;
}> {
  if (input.kind === "playwright") {
    if (input.driver === "chromium") {
      let launchedClose: (() => Promise<void>) | undefined;
      let livePage: { evaluate: <T, A = unknown>(fn: (arg: A) => T | Promise<T>, arg?: A) => Promise<T> } | undefined;
      const adapter = new PlaywrightBrowserAdapter({
        launch: async () => {
          const launched = await launchChromiumPage(input.url);
          launchedClose = launched.close;
          livePage = launched.page;
          return launched;
        },
      });
      return {
        browser: adapter,
        close: async () => {
          if (launchedClose) {
            await launchedClose();
          }
        },
        readStatus: async () => {
          if (!livePage) {
            return "";
          }
          return livePage.evaluate(() => {
            return document.getElementById("status")?.getAttribute("data-status") ?? "";
          }, undefined);
        },
      };
    }
    const fake = new DemoPlaywrightPage({ page: input.page, actionDelayMs: input.actionDelayMs });
    return {
      browser: new PlaywrightBrowserAdapter({ page: fake }),
      close: async () => undefined,
    };
  }

  if (input.driver === "chromium") {
    const client = new PlaywrightAgentBrowserClient(input.url);
    return {
      browser: new AgentBrowserAdapter({ client }),
      close: () => client.close(),
      readStatus: () => client.readStatus(),
    };
  }

  const client = new DemoAgentBrowserClient({ page: input.page, actionDelayMs: input.actionDelayMs });
  return {
    browser: new AgentBrowserAdapter({ client }),
    close: () => client.close(),
  };
}

async function waitForBusy(runtime: VoiceBrowserRuntime): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 2_000) {
    const state = runtime.getState();
    if (state === "normalizing" || state === "matching" || state === "executing") {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function syncMockPageFromBrowser(
  driver: DriverKind,
  adapter: { readStatus?: () => Promise<string> },
  server: TestAppServer,
): Promise<void> {
  if (driver === "chromium" && adapter.readStatus) {
    server.page.status = await adapter.readStatus();
  }
}

export { detectChromium };
