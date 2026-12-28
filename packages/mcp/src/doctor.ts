import { findChromeExecutable } from "@talonlabs/adapter-cdp";

export interface DoctorReport {
  node: { version: string; ok: boolean };
  adapters: Array<{ name: string; loadable: boolean; detail: string }>;
  browser: { available: boolean; path: string | null };
  demo: { ready: boolean; requiresApiKeys: false; requiresPrivateDir: false };
}

async function probeAdapter(name: string, loader: () => Promise<unknown>): Promise<{
  name: string;
  loadable: boolean;
  detail: string;
}> {
  try {
    await loader();
    return { name, loadable: true, detail: "loadable" };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "failed to load";
    return { name, loadable: false, detail };
  }
}

export async function collectDoctorReport(): Promise<DoctorReport> {
  const adapters = await Promise.all([
    probeAdapter("mock", async () => {
      await import("@talonlabs/adapter-spi");
    }),
    probeAdapter("cdp", async () => {
      await import("@talonlabs/adapter-cdp");
    }),
    probeAdapter("playwright", async () => {
      await import("@talonlabs/adapter-playwright");
    }),
    probeAdapter("agent-browser", async () => {
      await import("@talonlabs/adapter-agent-browser");
    }),
  ]);

  let browserPath: string | null = null;
  try {
    browserPath = await findChromeExecutable();
  } catch {
    browserPath = null;
  }

  const nodeMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
  return {
    node: { version: process.versions.node, ok: nodeMajor >= 20 },
    adapters,
    browser: { available: browserPath !== null, path: browserPath },
    demo: { ready: true, requiresApiKeys: false, requiresPrivateDir: false },
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines = [
    "talon-mcp doctor",
    `node: ${report.node.version} ${report.node.ok ? "ok" : "unsupported"}`,
    ...report.adapters.map(
      (adapter) => `adapter ${adapter.name}: ${adapter.loadable ? "loadable" : `unavailable (${adapter.detail})`}`,
    ),
    report.browser.available
      ? `browser: ready (${report.browser.path})`
      : "browser: not found (set VTB_CHROME_PATH or install Chromium)",
    "demo: ready (no API keys required, no closed-source modules required)",
  ];
  return `${lines.join("\n")}\n`;
}

export async function runDoctor(write: (text: string) => void = (text) => process.stdout.write(text)): Promise<number> {
  const report = await collectDoctorReport();
  write(formatDoctorReport(report));
  return report.node.ok ? 0 : 1;
}
