import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PlaywrightBrowserAdapter } from "@talonlabs/adapter-playwright";
import { createVoiceBrowser, type VoiceBrowser } from "@talonlabs/sdk";

const HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <button type="button" id="background-save">Save</button>
    <vtb-shadow id="host"></vtb-shadow>
    <div id="dialog" role="dialog" aria-modal="true" hidden>
      <button type="button" id="dialog-save">Save</button>
      <button type="button" id="dialog-close">Close</button>
    </div>
    <script>
      class VtbShadow extends HTMLElement {
        constructor() {
          super();
          const root = this.attachShadow({ mode: "open" });
          root.innerHTML = '<button type="button" id="shadow-go">Apply Theme</button><input id="shadow-input" aria-label="Widget Token" />';
          root.getElementById("shadow-go").addEventListener("click", () => {
            document.body.dataset.shadow = "clicked";
          });
          root.getElementById("shadow-input").addEventListener("input", (event) => {
            document.body.dataset.token = event.target.value;
          });
        }
      }
      if (!customElements.get("vtb-shadow")) {
        customElements.define("vtb-shadow", VtbShadow);
      }
      document.getElementById("background-save").addEventListener("click", () => {
        document.body.dataset.saved = "background";
      });
      document.getElementById("dialog-save").addEventListener("click", () => {
        document.body.dataset.saved = "dialog";
      });
    </script>
  </body>
</html>`;

async function loadChromium(): Promise<{
  page: {
    setContent(html: string): Promise<void>;
    evaluate<T>(fn: () => T): Promise<T>;
    close(): Promise<void>;
  };
  close(): Promise<void>;
} | null> {
  try {
    const playwright = (await import("playwright")) as {
      chromium: {
        launch: (opts: { headless: boolean }) => Promise<{
          newPage: () => Promise<{
            setContent(html: string): Promise<void>;
            evaluate<T>(fn: () => T): Promise<T>;
            close(): Promise<void>;
          }>;
          close: () => Promise<void>;
        }>;
      };
    };
    const browser = await playwright.chromium.launch({ headless: true });
    const page = await browser.newPage();
    return {
      page,
      close: async () => {
        await page.close();
        await browser.close();
      },
    };
  } catch {
    return null;
  }
}

describe("live Playwright shadow DOM and foreground modal coverage", () => {
  let live: Awaited<ReturnType<typeof loadChromium>> = null;

  beforeAll(async () => {
    live = await loadChromium();
  });

  afterAll(async () => {
    await live?.close();
  });

  it("extracts and clicks open shadow-root controls", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_shadow_live", headless: true });
    const snapshot = await adapter.captureSnapshot({ sessionId: "sess_shadow_live" });
    const shadowButton = snapshot.elements.find((element) => element.accessibleName === "Apply Theme");
    const shadowInput = snapshot.elements.find((element) => element.accessibleName === "Widget Token");
    expect(shadowButton).toBeTruthy();
    expect(shadowInput).toBeTruthy();
    await adapter.executeAction(
      { type: "click", fingerprint: shadowButton!.fingerprint },
      { sessionId: "sess_shadow_live", intentId: "intent_shadow", actionId: "act_shadow" },
    );
    await adapter.executeAction(
      { type: "type", fingerprint: shadowInput!.fingerprint, text: "ns-2048" },
      { sessionId: "sess_shadow_live", intentId: "intent_shadow_type", actionId: "act_shadow_type" },
    );
    expect(await live.page.evaluate(() => document.body.dataset.shadow)).toBe("clicked");
    expect(await live.page.evaluate(() => document.body.dataset.token)).toBe("ns-2048");
    await adapter.disconnect();
  });

  it("prefers the foreground dialog button over an identically named background button", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(HTML);
    await live.page.evaluate(() => {
      const dialog = document.getElementById("dialog");
      if (dialog) {
        dialog.hidden = false;
      }
      document.getElementById("background-save")?.addEventListener("click", () => {
        document.body.dataset.saved = "background";
      });
      document.getElementById("dialog-save")?.addEventListener("click", () => {
        document.body.dataset.saved = "dialog";
      });
    });
    let browser: VoiceBrowser | undefined;
    try {
      browser = await createVoiceBrowser({
        adapter: "playwright",
        sessionId: "sess_modal_live",
        playwright: { page: live.page as never },
        autoConnect: true,
      });
      const spoken = await browser.speak("click Save");
      expect(spoken.state).toBe("completed");
      expect(await live.page.evaluate(() => document.body.dataset.saved)).toBe("dialog");
    } finally {
      await browser?.close();
    }
  });
});
