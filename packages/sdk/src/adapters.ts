import type { BrowserAdapter } from "@talonlabs/adapter-spi";
import { SdkError } from "./errors.js";
import { DEFAULT_SDK_PAGE } from "./default-page.js";
import { ADAPTER_PRESETS, type AdapterPreset, type CreateVoiceBrowserOptions } from "./types.js";

export function isAdapterPreset(value: unknown): value is AdapterPreset {
  return typeof value === "string" && (ADAPTER_PRESETS as readonly string[]).includes(value);
}

export function isBrowserAdapter(value: unknown): value is BrowserAdapter {
  if (!value || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<BrowserAdapter>;
  return (
    typeof candidate.connect === "function" &&
    typeof candidate.disconnect === "function" &&
    typeof candidate.getCapabilities === "function" &&
    typeof candidate.captureSnapshot === "function" &&
    typeof candidate.executeAction === "function"
  );
}

export async function resolveAdapter(
  options: CreateVoiceBrowserOptions,
): Promise<{ adapter: BrowserAdapter; owned: boolean; preset: AdapterPreset | "custom" }> {
  if (options.adapter !== undefined && !isAdapterPreset(options.adapter)) {
    if (!isBrowserAdapter(options.adapter)) {
      throw new SdkError(
        "INVALID_ADAPTER",
        "Custom adapter must implement connect, disconnect, getCapabilities, captureSnapshot, and executeAction.",
      );
    }
    return { adapter: options.adapter, owned: false, preset: "custom" };
  }

  const preset = options.adapter ?? "mock";
  try {
    if (preset === "mock") {
      // Mock stays on the SPI package so optional browser adapters are never loaded.
      const { MockBrowserAdapter } = await import("@talonlabs/adapter-spi");
      const adapter = new MockBrowserAdapter({
        page: options.mock?.page ?? options.page ?? DEFAULT_SDK_PAGE,
        executeDelayMs: options.mock?.executeDelayMs,
      });
      return { adapter, owned: true, preset };
    }

    if (preset === "playwright") {
      const { PlaywrightBrowserAdapter } = await import("@talonlabs/adapter-playwright");
      return {
        adapter: new PlaywrightBrowserAdapter(options.playwright),
        owned: true,
        preset,
      };
    }

    if (preset === "agent-browser") {
      const { AgentBrowserAdapter } = await import("@talonlabs/adapter-agent-browser");
      return {
        adapter: new AgentBrowserAdapter(options.agentBrowser),
        owned: true,
        preset,
      };
    }

    const { CdpBrowserAdapter } = await import("@talonlabs/adapter-cdp");
    return {
      adapter: new CdpBrowserAdapter(options.cdp),
      owned: true,
      preset,
    };
  } catch (error) {
    if (error instanceof SdkError) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "Unknown adapter load failure.";
    throw new SdkError("ADAPTER_LOAD_FAILED", `Failed to load adapter preset "${preset}": ${message}`);
  }
}
