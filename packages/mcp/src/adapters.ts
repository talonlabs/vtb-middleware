import type { BrowserAdapter } from "@talonlabs/adapter-spi";

export type AdapterName = "cdp" | "playwright" | "agent-browser";

export async function loadCliAdapter(name: AdapterName): Promise<BrowserAdapter> {
  if (name === "cdp") {
    const { CdpBrowserAdapter } = await import("@talonlabs/adapter-cdp");
    return new CdpBrowserAdapter();
  }
  if (name === "playwright") {
    const { PlaywrightBrowserAdapter } = await import("@talonlabs/adapter-playwright");
    return new PlaywrightBrowserAdapter();
  }
  const { AgentBrowserAdapter } = await import("@talonlabs/adapter-agent-browser");
  return new AgentBrowserAdapter();
}
