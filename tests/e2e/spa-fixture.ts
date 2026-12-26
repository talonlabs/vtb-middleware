import { createServer, type Server } from "node:http";
import type { MockElement, MockPage } from "@talonlabs/adapter-spi";

export function spaFingerprint(id: string): string {
  return `fp_${id.replace(/[^a-zA-Z0-9]+/g, "_")}`;
}

export const SPA_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>SPA Widgets</title>
    <style>
      body { font-family: sans-serif; margin: 24px; }
      label, input, button { display: inline-block; margin: 6px; }
      [hidden] { display: none; }
      #spa-status { margin-top: 16px; font-weight: 600; }
    </style>
  </head>
  <body>
    <h1>SPA Widgets</h1>
    <p id="spa-status" data-status="idle">idle</p>
    <div role="tablist" aria-label="Sections">
      <button role="tab" id="tab-overview" type="button" aria-selected="true" aria-controls="panel-overview">Overview</button>
      <button role="tab" id="tab-billing" type="button" aria-selected="false" aria-controls="panel-billing">Billing</button>
    </div>
    <section id="panel-overview" role="tabpanel" aria-labelledby="tab-overview">
      <label>Search products <input id="spa-search" type="search" /></label>
      <div>
        <span id="plan-label">Plan</span>
        <button id="spa-plan" role="combobox" type="button" aria-labelledby="plan-label" aria-expanded="false" aria-controls="plan-list">Choose plan</button>
        <ul id="plan-list" role="listbox" aria-label="Plans" hidden>
          <li role="option" id="opt-basic" data-value="Basic">Basic</li>
          <li role="option" id="opt-pro" data-value="Pro">Pro</li>
        </ul>
      </div>
      <button id="spa-alerts" role="switch" type="button" aria-checked="false">Enable alerts</button>
      <button id="spa-save" type="button">Save</button>
      <button id="spa-delete" type="button" aria-disabled="true">Delete</button>
    </section>
    <section id="panel-billing" role="tabpanel" aria-labelledby="tab-billing" hidden>
      <button id="spa-upgrade" type="button">Upgrade plan</button>
    </section>
    <div id="legacy-dialog" role="dialog" aria-label="Legacy settings" aria-hidden="true" inert>
      <label>Legacy search <input id="legacy-search" type="text" /></label>
      <button id="spa-save-legacy" type="button">Save</button>
      <button id="spa-delete-legacy" type="button">Delete legacy</button>
    </div>
    <script>
      var status = document.getElementById("spa-status");
      var setStatus = function (value) {
        status.dataset.status = value;
        status.textContent = value;
      };
      var tabs = [document.getElementById("tab-overview"), document.getElementById("tab-billing")];
      var panels = [document.getElementById("panel-overview"), document.getElementById("panel-billing")];
      tabs.forEach(function (tab, index) {
        tab.addEventListener("click", function () {
          tabs.forEach(function (item, itemIndex) {
            item.setAttribute("aria-selected", itemIndex === index ? "true" : "false");
            panels[itemIndex].hidden = itemIndex !== index;
          });
          setStatus("tab:" + tab.id);
        });
      });
      var plan = document.getElementById("spa-plan");
      var planList = document.getElementById("plan-list");
      plan.addEventListener("click", function () {
        var nextOpen = planList.hidden;
        planList.hidden = !nextOpen;
        plan.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      });
      planList.querySelectorAll("[role='option']").forEach(function (option) {
        option.addEventListener("click", function () {
          var value = option.dataset.value || option.textContent;
          plan.dataset.selected = value;
          plan.textContent = value;
          plan.setAttribute("aria-expanded", "false");
          planList.hidden = true;
          setStatus("selected:" + value);
        });
      });
      var alerts = document.getElementById("spa-alerts");
      alerts.addEventListener("click", function () {
        var next = alerts.getAttribute("aria-checked") === "true" ? "false" : "true";
        alerts.setAttribute("aria-checked", next);
        setStatus("alerts:" + next);
      });
      var save = document.getElementById("spa-save");
      save.addEventListener("click", function () {
        save.dataset.clicked = "true";
        setStatus("saved");
      });
      var remove = document.getElementById("spa-delete");
      remove.addEventListener("click", function () {
        remove.dataset.clicked = "true";
        setStatus("deleted");
      });
      var legacyDelete = document.getElementById("spa-delete-legacy");
      legacyDelete.addEventListener("click", function () {
        legacyDelete.dataset.clicked = "true";
      });
    </script>
  </body>
</html>`;

export interface SpaTestServer {
  url: string;
  close: () => Promise<void>;
}

export async function startSpaServer(): Promise<SpaTestServer> {
  const server: Server = createServer((_request, response) => {
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(SPA_HTML);
  });
  const listening = Promise.withResolvers<void>();
  server.once("error", listening.reject);
  server.listen(0, "127.0.0.1", () => listening.resolve());
  await listening.promise;
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => {
      const closed = Promise.withResolvers<void>();
      server.close((error) => {
        if (error) {
          closed.reject(error);
          return;
        }
        closed.resolve();
      });
      return closed.promise;
    },
  };
}

function element(
  id: string,
  role: string,
  accessibleName: string,
  overrides: Partial<MockElement> = {},
): MockElement {
  return {
    elementId: `el_${id}`,
    fingerprint: spaFingerprint(id),
    role,
    accessibleName,
    text: accessibleName,
    tagName: "button",
    attributes: { id },
    boundingBox: { x: 24, y: 24, width: 140, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    ...overrides,
  };
}

export function createSpaMockPage(): MockPage {
  return {
    url: "https://example.test/spa",
    title: "SPA Widgets",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements: [
      element("spa-tab-overview", "tab", "Overview", {
        attributes: { id: "spa-tab-overview", role: "tab", "aria-selected": "true" },
      }),
      element("spa-tab-billing", "tab", "Billing", {
        attributes: { id: "spa-tab-billing", role: "tab", "aria-selected": "false" },
      }),
      element("spa-search", "searchbox", "Search products", {
        tagName: "input",
        text: "",
        attributes: { id: "spa-search", type: "search" },
      }),
      element("spa-plan", "combobox", "Plan", {
        tagName: "div",
        attributes: { id: "spa-plan", role: "combobox", "aria-expanded": "false" },
      }),
      element("spa-opt-basic", "option", "Basic", {
        tagName: "div",
        attributes: { id: "spa-opt-basic", role: "option", "data-value": "Basic" },
      }),
      element("spa-opt-pro", "option", "Pro", {
        tagName: "div",
        attributes: { id: "spa-opt-pro", role: "option", "data-value": "Pro" },
      }),
      element("spa-alerts", "switch", "Enable alerts", {
        attributes: { id: "spa-alerts", role: "switch", "aria-checked": "false" },
      }),
      element("spa-save", "button", "Save"),
      element("spa-save-legacy", "button", "Save", {
        visible: false,
        attributes: { id: "spa-save-legacy", "aria-hidden": "true" },
      }),
      element("spa-upgrade", "button", "Upgrade plan", {
        visible: false,
      }),
      element("spa-delete", "button", "Delete", {
        enabled: false,
        attributes: { id: "spa-delete", "aria-disabled": "true" },
      }),
    ],
  };
}
