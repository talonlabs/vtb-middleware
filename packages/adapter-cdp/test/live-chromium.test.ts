import { createServer, type Server } from "node:http";
import { parseDOMSnapshot } from "@talonlabs/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CdpBrowserAdapter,
  errorMessage,
  findChromeExecutable,
  launchLocalChrome,
  type LocalChromeLaunch,
} from "../src/index.ts";

const LIVE_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>CDP Live Fixture</title>
    <style>
      body { font-family: sans-serif; margin: 24px; }
      label { display: block; margin: 8px 0; }
      button { margin: 4px; }
    </style>
  </head>
  <body>
    <h1>CDP Live</h1>
    <label>Search <input id="q" type="search" /></label>
    <label>Country
      <select id="country">
        <option value="US">United States</option>
        <option value="CN">China</option>
        <option value="DE">Germany</option>
      </select>
    </label>
    <button id="submit" type="button">Submit</button>
    <button id="alerts" role="switch" aria-checked="false" type="button">Enable alerts</button>
    <div role="tablist">
      <button id="tab-overview" role="tab" aria-selected="true" type="button">Overview</button>
      <button id="tab-billing" role="tab" aria-selected="false" type="button">Billing</button>
    </div>
    <span id="plan-label">Plan</span>
    <button id="plan" role="combobox" type="button" aria-labelledby="plan-label" aria-expanded="false" aria-controls="plan-list">Choose plan</button>
    <ul id="plan-list" role="listbox" aria-label="Plans" hidden>
      <li role="option" id="opt-basic" data-value="Basic">Basic</li>
      <li role="option" id="opt-pro" data-value="Pro">Pro</li>
    </ul>
    <p id="status" data-status="idle">idle</p>
    <script>
      var status = document.getElementById("status");
      var setStatus = function (value) {
        status.dataset.status = value;
        status.textContent = value;
      };
      document.getElementById("submit").addEventListener("click", function () {
        setStatus("submitted:" + document.getElementById("q").value);
      });
      document.getElementById("alerts").addEventListener("click", function () {
        var el = document.getElementById("alerts");
        var next = el.getAttribute("aria-checked") === "true" ? "false" : "true";
        el.setAttribute("aria-checked", next);
        setStatus("alerts:" + next);
      });
      var tabs = Array.from(document.querySelectorAll('[role="tab"]'));
      tabs.forEach(function (tab) {
        tab.addEventListener("click", function () {
          tabs.forEach(function (item) {
            item.setAttribute("aria-selected", item === tab ? "true" : "false");
          });
          setStatus("tab:" + tab.id);
        });
      });
      var plan = document.getElementById("plan");
      var planList = document.getElementById("plan-list");
      plan.addEventListener("click", function () {
        var nextOpen = planList.hidden;
        planList.hidden = !nextOpen;
        plan.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      });
      planList.querySelectorAll('[role="option"]').forEach(function (option) {
        option.addEventListener("click", function () {
          var value = option.dataset.value || option.textContent;
          plan.dataset.selected = value;
          plan.textContent = value;
          plan.setAttribute("aria-expanded", "false");
          planList.hidden = true;
          setStatus("selected:" + value);
        });
      });
    </script>
  </body>
</html>`;

const executable = await findChromeExecutable();
const availability = {
  available: executable !== null,
  executable,
  reason: executable
    ? `Chrome executable found at ${executable}.`
    : "No Chrome or Chromium executable found.",
};

// Chrome startup is CPU-heavy. Defer it so parallel latency-gated unit tests are not starved.
const CHROME_START_DELAY_MS = 10_000;

describe("live Chromium CDP availability", () => {
  it("records whether Chrome or Chromium is available", () => {
    expect(typeof availability.available).toBe("boolean");
    if (!availability.available) {
      console.warn(`Skipping live Chromium CDP assertions: ${availability.reason}`);
    }
  });
});

describe.skipIf(!availability.available)("live Chromium CDP adapter", () => {
  let server: Server;
  let url: string;
  let prelaunched: LocalChromeLaunch | null = null;

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      });
      response.end(LIVE_HTML);
    });
    const listening = Promise.withResolvers<void>();
    server.once("error", listening.reject);
    server.listen(0, "127.0.0.1", () => listening.resolve());
    await listening.promise;
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    url = `http://127.0.0.1:${port}/`;
  });

  afterAll(async () => {
    if (prelaunched) {
      await prelaunched.close();
      prelaunched = null;
    }
    server.closeAllConnections();
    const closed = Promise.withResolvers<void>();
    server.close((error) => {
      if (error) {
        closed.reject(error);
        return;
      }
      closed.resolve();
    });
    await closed.promise;
  });

  it(
    "runs snapshot, type, click, native select, ARIA widgets, screenshot, and disconnect",
    async (context) => {
      const adapter = new CdpBrowserAdapter({ actionTimeoutMs: 15_000 });
      const sessionId = "sess_cdp_live";
      const options = (actionId: string) => ({
        sessionId,
        intentId: "intent_cdp_live",
        actionId,
      });
      const { promise: delay, resolve: releaseDelay } = Promise.withResolvers<void>();
      setTimeout(releaseDelay, CHROME_START_DELAY_MS);
      await delay;
      try {
        prelaunched = await launchLocalChrome({
          headless: true,
          executable: availability.executable ?? undefined,
          timeoutMs: 8_000,
          lowPriority: true,
        });
      } catch (error) {
        context.skip(`Chromium could not launch: ${errorMessage(error)}`);
      }
      try {
        await adapter.connect({
          sessionId,
          headless: true,
          endpoint: prelaunched!.endpoint,
        });
        const navigated = await adapter.executeAction(
          { type: "navigate", url },
          options("act_navigate"),
        );
        expect(navigated.success).toBe(true);
        expect(navigated.postAction.url).toBe(url);

        const initial = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId }),
        );
        const search = initial.elements.find((element) => element.accessibleName === "Search");
        const country = initial.elements.find((element) => element.accessibleName === "Country");
        const submit = initial.elements.find((element) => element.accessibleName === "Submit");
        const alerts = initial.elements.find(
          (element) => element.accessibleName === "Enable alerts",
        );
        const billing = initial.elements.find((element) => element.accessibleName === "Billing");
        const plan = initial.elements.find((element) => element.accessibleName === "Plan");
        expect(search?.role).toBe("searchbox");
        expect(country?.role).toBe("combobox");
        expect(country?.attributes.options).toContain("CN");
        expect(submit?.role).toBe("button");
        expect(alerts?.role).toBe("switch");
        expect(billing?.role).toBe("tab");
        expect(plan?.role).toBe("combobox");

        const typed = await adapter.executeAction(
          { type: "type", fingerprint: search!.fingerprint, text: "laptops" },
          options("act_type"),
        );
        expect(typed.success).toBe(true);

        const appended = await adapter.executeAction(
          {
            type: "type",
            fingerprint: search!.fingerprint,
            text: " pro",
            clear: false,
          },
          options("act_type_append"),
        );
        expect(appended.success).toBe(true);

        const clickedSubmit = await adapter.executeAction(
          { type: "click", fingerprint: submit!.fingerprint },
          options("act_submit"),
        );
        expect(clickedSubmit.success).toBe(true);

        const selectedCountry = await adapter.executeAction(
          { type: "select", fingerprint: country!.fingerprint, value: "CN" },
          options("act_country"),
        );
        expect(selectedCountry.success).toBe(true);

        const toggled = await adapter.executeAction(
          { type: "click", fingerprint: alerts!.fingerprint },
          options("act_alerts"),
        );
        expect(toggled.success).toBe(true);

        const tabbed = await adapter.executeAction(
          { type: "click", fingerprint: billing!.fingerprint },
          options("act_tab"),
        );
        expect(tabbed.success).toBe(true);

        const selectedPlan = await adapter.executeAction(
          { type: "select", fingerprint: plan!.fingerprint, value: "Pro" },
          options("act_plan"),
        );
        expect(selectedPlan.success).toBe(true);

        const scrolled = await adapter.executeAction(
          { type: "scroll", direction: "down", amount: 120 },
          options("act_scroll"),
        );
        expect(scrolled.success).toBe(true);

        const shot = await adapter.executeAction(
          { type: "screenshot", fullPage: true },
          options("act_screenshot"),
        );
        expect(shot.success).toBe(true);
        expect(shot.screenshot?.mimeType).toBe("image/png");
        expect(Buffer.from(shot.screenshot?.base64 ?? "", "base64").subarray(0, 4)).toEqual(
          Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        );
        expect(shot.screenshot?.width).toBeGreaterThan(0);
        expect(shot.screenshot?.height).toBeGreaterThan(0);

        const finalSnapshot = parseDOMSnapshot(
          await adapter.captureSnapshot({ sessionId }),
        );
        const byName = new Map(finalSnapshot.elements.map((element) => [element.accessibleName, element]));
        expect(byName.get("Search")?.text).toBe("laptops pro");
        expect(byName.get("Country")?.text).toBe("CN");
        expect(byName.get("Enable alerts")?.attributes["aria-checked"]).toBe("true");
        expect(byName.get("Billing")?.attributes["aria-selected"]).toBe("true");
        expect(byName.get("Overview")?.attributes["aria-selected"]).toBe("false");
        expect(byName.get("Plan")?.text).toBe("Pro");
      } finally {
        await adapter.disconnect();
      }
    },
    45_000,
  );
});
