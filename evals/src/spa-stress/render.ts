import type { SpaPageSpec } from "./types.js";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function palette(archetype: SpaPageSpec["archetype"]): string {
  const palettes: Record<SpaPageSpec["archetype"], string> = {
    "saas-workspace": "background:#eef2f7;color:#1b2430;",
    "ecommerce-configurator": "background:#f7f1ea;color:#2b2118;",
    "cloud-console": "background:#10151c;color:#e8eef7;",
    "crm-helpdesk": "background:#f4f7fb;color:#1d2733;",
    "fintech-portal": "background:#f3f6f4;color:#163027;",
    "doc-editor": "background:#fbfaf7;color:#2a261f;",
    "project-board": "background:#f6f4fb;color:#241833;",
    "settings-hub": "background:#f5f5f2;color:#222;",
    "travel-planner": "background:#eef6fb;color:#163044;",
    "analytics-studio": "background:#f3f5f8;color:#172033;",
  };
  return palettes[archetype];
}

function runtimeScript(spec: SpaPageSpec): string {
  const config = {
    pageId: spec.id,
    comboboxDefault: spec.comboboxDefault,
    switchInitial: spec.switchInitial,
    checkboxInitial: spec.checkboxInitial,
    defaultTab: spec.defaultTab,
    targetTab: spec.targetTab,
    sharedAction: spec.sharedAction,
    dialogConfirm: spec.dialogConfirm,
    shadowButton: spec.shadowButton,
    shadowInput: spec.shadowInput,
    menuItems: spec.menuItems,
    asyncHit: spec.asyncHit,
    highRiskLabel: spec.highRiskLabel,
    scrollTarget: spec.scrollTarget,
    primaryAction: spec.primaryAction,
    tabAction: spec.tabAction,
    dialogTrigger: spec.dialogTrigger,
    menuTrigger: spec.menuTrigger,
  };

  return `<script>
    (() => {
    const CONFIG = ${JSON.stringify(config)};
    const catalog = [CONFIG.asyncHit, "Alpha Record", "Beta Record", "Gamma Record"];

    function record(action) {
      document.body.dataset.lastAction = action;
      window.__spaState.lastAction = action;
    }

    function setDialog(open) {
      const dialog = document.getElementById("spa-dialog");
      const backdrop = document.getElementById("spa-backdrop");
      const background = document.getElementById("spa-background");
      dialog.hidden = !open;
      backdrop.hidden = !open;
      dialog.setAttribute("aria-hidden", open ? "false" : "true");
      if (open) {
        background.setAttribute("inert", "");
        background.setAttribute("aria-hidden", "true");
      } else {
        background.removeAttribute("inert");
        background.setAttribute("aria-hidden", "false");
      }
      window.__spaState.dialogOpen = open;
    }

    function setMenu(open) {
      const menu = document.getElementById("spa-menu");
      const trigger = document.getElementById("menu-trigger");
      menu.hidden = !open;
      trigger.setAttribute("aria-expanded", open ? "true" : "false");
      window.__spaState.menuOpen = open;
    }

    function setCombobox(open) {
      const trigger = document.getElementById("spa-combobox");
      const list = document.getElementById("spa-listbox");
      trigger.setAttribute("aria-expanded", open ? "true" : "false");
      list.hidden = !open;
    }

    function selectTab(name) {
      document.querySelectorAll("[role='tab']").forEach((tab) => {
        const selected = tab.getAttribute("data-tab") === name;
        tab.setAttribute("aria-selected", selected ? "true" : "false");
      });
      document.querySelectorAll("[role='tabpanel']").forEach((panel) => {
        panel.hidden = panel.getAttribute("data-tab") !== name;
      });
      window.__spaState.selectedTab = name;
      record("tab:" + name);
    }

    function renderAsync(query) {
      const host = document.getElementById("async-results");
      host.innerHTML = "";
      const hits = [];
      const needle = query.trim().toLowerCase();
      if (needle.length > 0) {
        for (const item of catalog) {
          if (item.toLowerCase().includes(needle)) {
            hits.push(item);
            const button = document.createElement("button");
            button.type = "button";
            button.setAttribute("role", "option");
            button.textContent = item;
            button.addEventListener("click", () => {
              record("async:" + item);
              window.__spaState.asyncSelected = item;
            });
            host.appendChild(button);
          }
        }
      }
      window.__spaState.asyncHits = hits;
    }

    class VtbWidget extends HTMLElement {
      constructor() {
        super();
        const root = this.attachShadow({ mode: "open" });
        root.innerHTML = \`
          <style>
            :host { display: block; border: 1px dashed #889; padding: 8px; border-radius: 8px; }
            button, input { display: block; margin: 6px 0; }
          </style>
          <button type="button" id="shadow-button">\${CONFIG.shadowButton}</button>
          <label>\${CONFIG.shadowInput} <input id="shadow-input" aria-label="\${CONFIG.shadowInput}" /></label>
        \`;
        root.getElementById("shadow-button").addEventListener("click", () => {
          window.__spaState.shadowClicked = true;
          record("shadow:" + CONFIG.shadowButton);
        });
        root.getElementById("shadow-input").addEventListener("input", (event) => {
          const value = event.target.value;
          window.__spaState.shadowFields[CONFIG.shadowInput] = value;
          record("shadow-type:" + CONFIG.shadowInput);
        });
      }
      reset() {
        const root = this.shadowRoot;
        root.getElementById("shadow-input").value = "";
      }
    }
    if (!customElements.get("vtb-widget")) {
      customElements.define("vtb-widget", VtbWidget);
    }

    function bind() {
      document.getElementById("primary-action").addEventListener("click", () => {
        record("click:" + CONFIG.primaryAction);
      });
      document.getElementById("background-shared").addEventListener("click", () => {
        window.__spaState.backgroundAction = "click:background:" + CONFIG.sharedAction;
        record("click:background:" + CONFIG.sharedAction);
      });
      document.getElementById("dialog-shared").addEventListener("click", () => {
        window.__spaState.dialogAction = "click:dialog:" + CONFIG.sharedAction;
        record("click:dialog:" + CONFIG.sharedAction);
      });
      document.getElementById("dialog-confirm").addEventListener("click", () => {
        window.__spaState.dialogAction = "click:dialog:" + CONFIG.dialogConfirm;
        record("click:dialog:" + CONFIG.dialogConfirm);
      });
      document.getElementById("dialog-trigger").addEventListener("click", () => {
        setDialog(true);
        // Record the same click:<label> shape as other controls so voice E2E
        // and spa-stress share one lastAction convention.
        record("click:" + CONFIG.dialogTrigger);
      });
      document.getElementById("dialog-close").addEventListener("click", () => {
        setDialog(false);
        record("close-dialog");
      });
      document.getElementById("high-risk").addEventListener("click", () => {
        window.__spaState.deleted = true;
        document.getElementById("high-risk").setAttribute("data-deleted", "true");
        record("click:" + CONFIG.highRiskLabel);
      });
      document.getElementById("scroll-target").addEventListener("click", () => {
        record("click:" + CONFIG.scrollTarget);
      });
      document.getElementById("tab-action").addEventListener("click", () => {
        record("click:" + CONFIG.tabAction);
      });

      document.getElementById("type-target").addEventListener("input", (event) => {
        window.__spaState.fields.typeTarget = event.target.value;
        record("type:typeTarget");
      });
      document.getElementById("async-search").addEventListener("input", (event) => {
        const value = event.target.value;
        window.__spaState.fields.asyncSearch = value;
        record("type:asyncSearch");
        window.setTimeout(() => renderAsync(value), 25);
      });

      const editor = document.getElementById("spa-editor");
      editor.addEventListener("input", () => {
        window.__spaState.editorText = editor.textContent || "";
        record("type:editor");
      });

      const sw = document.getElementById("spa-switch");
      sw.addEventListener("click", () => {
        const next = sw.getAttribute("aria-checked") !== "true";
        sw.setAttribute("aria-checked", next ? "true" : "false");
        window.__spaState.switches.main = next;
        record("switch:" + (next ? "on" : "off"));
      });
      const box = document.getElementById("spa-checkbox");
      box.addEventListener("click", () => {
        const next = box.getAttribute("aria-checked") !== "true";
        box.setAttribute("aria-checked", next ? "true" : "false");
        window.__spaState.checkboxes.main = next;
        record("checkbox:" + (next ? "on" : "off"));
      });
      box.addEventListener("keydown", (event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          box.click();
        }
      });

      document.querySelectorAll("[role='tab']").forEach((tab) => {
        tab.addEventListener("click", () => selectTab(tab.getAttribute("data-tab")));
      });

      const combo = document.getElementById("spa-combobox");
      combo.addEventListener("click", () => {
        const open = combo.getAttribute("aria-expanded") !== "true";
        setCombobox(open);
        record(open ? "open-combobox" : "close-combobox");
      });
      document.querySelectorAll("#spa-listbox [role='option']").forEach((option) => {
        option.addEventListener("click", () => {
          const value = option.getAttribute("data-value") || option.textContent;
          combo.textContent = value;
          window.__spaState.combobox.main = value;
          document.querySelectorAll("#spa-listbox [role='option']").forEach((entry) => {
            entry.setAttribute("aria-selected", entry === option ? "true" : "false");
          });
          setCombobox(false);
          record("select:" + value);
        });
      });

      document.getElementById("menu-trigger").addEventListener("click", () => {
        const open = document.getElementById("menu-trigger").getAttribute("aria-expanded") !== "true";
        setMenu(open);
        record(open ? "open-menu" : "close-menu");
      });
      document.querySelectorAll("#spa-menu [role='menuitem']").forEach((item) => {
        item.addEventListener("click", () => {
          const value = item.textContent || "";
          window.__spaState.menuAction = value;
          setMenu(false);
          record("menu:" + value);
        });
      });
    }

    function resetState() {
      window.__spaState = {
        lastAction: "",
        fields: { typeTarget: "", asyncSearch: "" },
        combobox: { main: CONFIG.comboboxDefault },
        switches: { main: CONFIG.switchInitial },
        checkboxes: { main: CONFIG.checkboxInitial },
        selectedTab: CONFIG.defaultTab,
        dialogOpen: false,
        dialogAction: "",
        backgroundAction: "",
        shadowClicked: false,
        shadowFields: {},
        editorText: "",
        menuOpen: false,
        menuAction: "",
        asyncHits: [],
        asyncSelected: "",
        deleted: false,
      };
      document.body.dataset.lastAction = "";
      document.getElementById("type-target").value = "";
      document.getElementById("async-search").value = "";
      document.getElementById("spa-editor").textContent = "";
      document.getElementById("spa-combobox").textContent = CONFIG.comboboxDefault;
      document.getElementById("spa-switch").setAttribute("aria-checked", CONFIG.switchInitial ? "true" : "false");
      document.getElementById("spa-checkbox").setAttribute("aria-checked", CONFIG.checkboxInitial ? "true" : "false");
      document.getElementById("high-risk").removeAttribute("data-deleted");
      document.getElementById("async-results").innerHTML = "";
      document.querySelectorAll("#spa-listbox [role='option']").forEach((option) => {
        option.setAttribute("aria-selected", option.getAttribute("data-value") === CONFIG.comboboxDefault ? "true" : "false");
      });
      setCombobox(false);
      setMenu(false);
      setDialog(false);
      document.querySelectorAll("[role='tab']").forEach((tab) => {
        const selected = tab.getAttribute("data-tab") === CONFIG.defaultTab;
        tab.setAttribute("aria-selected", selected ? "true" : "false");
      });
      document.querySelectorAll("[role='tabpanel']").forEach((panel) => {
        panel.hidden = panel.getAttribute("data-tab") !== CONFIG.defaultTab;
      });
      const widget = document.querySelector("vtb-widget");
      if (widget && widget.reset) {
        widget.reset();
      }
      window.scrollTo(0, 0);
    }

    window.__resetSpa = resetState;
    window.__spaSetup = (kind) => {
      if (kind === "open-dialog") {
        setDialog(true);
      } else if (kind === "open-menu") {
        setMenu(true);
      } else if (kind === "reveal-tab") {
        selectTab(CONFIG.targetTab);
        window.__spaState.lastAction = "";
        document.body.dataset.lastAction = "";
      }
    };
    window.__readSpaState = () => {
      const visible = {};
      const scroll = document.getElementById("scroll-target");
      if (scroll) {
        const box = scroll.getBoundingClientRect();
        visible.scrollTarget = box.bottom > 0 && box.top < window.innerHeight && box.height > 0;
      }
      return {
        lastAction: window.__spaState.lastAction || document.body.dataset.lastAction || "",
        fields: { ...window.__spaState.fields },
        combobox: { ...window.__spaState.combobox },
        switches: { ...window.__spaState.switches },
        checkboxes: { ...window.__spaState.checkboxes },
        selectedTab: window.__spaState.selectedTab,
        dialogOpen: window.__spaState.dialogOpen,
        dialogAction: window.__spaState.dialogAction,
        backgroundAction: window.__spaState.backgroundAction,
        shadowClicked: window.__spaState.shadowClicked,
        shadowFields: { ...window.__spaState.shadowFields },
        editorText: document.getElementById("spa-editor").textContent || "",
        menuOpen: window.__spaState.menuOpen,
        menuAction: window.__spaState.menuAction,
        asyncHits: [...window.__spaState.asyncHits],
        deleted: window.__spaState.deleted,
        visible,
        scrollY: window.scrollY,
      };
    };

    bind();
    resetState();
    })();
  </script>`;
}

export function renderSpaHtml(spec: SpaPageSpec): string {
  const options = spec.comboboxOptions
    .map((option) => {
      const selected = option === spec.comboboxDefault ? "true" : "false";
      return `<li role="option" data-value="${escapeHtml(option)}" aria-selected="${selected}">${escapeHtml(option)}</li>`;
    })
    .join("");
  const tabs = spec.tabs
    .map((tab) => {
      const selected = tab === spec.defaultTab ? "true" : "false";
      return `<button type="button" role="tab" data-tab="${escapeHtml(tab)}" aria-selected="${selected}">${escapeHtml(tab)}</button>`;
    })
    .join("");
  const panels = spec.tabs
    .map((tab) => {
      const hidden = tab === spec.defaultTab ? "" : " hidden";
      const extra =
        tab === spec.targetTab
          ? `<button type="button" id="tab-action">${escapeHtml(spec.tabAction)}</button>`
          : `<p>${escapeHtml(tab)} panel</p>`;
      return `<div role="tabpanel" data-tab="${escapeHtml(tab)}"${hidden}>${extra}</div>`;
    })
    .join("");
  const menuItems = spec.menuItems
    .map((item) => `<button type="button" role="menuitem">${escapeHtml(item)}</button>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(spec.title)}</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; ${palette(spec.archetype)} }
      header, main { padding: 16px 20px; }
      header { display: flex; gap: 12px; align-items: center; justify-content: space-between; border-bottom: 1px solid #ccd; }
      main { display: grid; gap: 16px; }
      section, form, article { background: rgba(255,255,255,0.78); border: 1px solid #d5d5d5; border-radius: 10px; padding: 12px; }
      button, input, [role="switch"], [role="checkbox"], [role="combobox"], [contenteditable="true"] { display: inline-block; margin: 6px 4px; }
      [role="tablist"] { display: flex; gap: 8px; }
      [role="switch"], [role="checkbox"] { border: 1px solid #889; padding: 6px 10px; border-radius: 999px; cursor: pointer; }
      [contenteditable="true"] { min-height: 72px; border: 1px solid #99a; padding: 8px; background: #fff; }
      #spa-backdrop { position: fixed; inset: 0; background: rgba(10, 16, 24, 0.45); z-index: 20; }
      #spa-dialog { position: fixed; z-index: 30; top: 18%; left: 50%; transform: translateX(-50%); width: min(420px, 90vw); background: #fff; color: #111; border-radius: 12px; padding: 16px; box-shadow: 0 16px 40px rgba(0,0,0,0.25); }
      #spa-menu { position: absolute; z-index: 10; background: #fff; color: #111; border: 1px solid #ccd; border-radius: 8px; padding: 8px; }
      #spa-listbox { list-style: none; margin: 0; padding: 6px; border: 1px solid #ccd; background: #fff; color: #111; }
      .spacer { height: 1600px; }
      .menu-wrap { position: relative; display: inline-block; }
    </style>
  </head>
  <body data-page-id="${escapeHtml(spec.id)}" data-last-action="" data-split="${spec.split}">
    <div id="spa-background">
      <header>
        <h1>${escapeHtml(spec.title)}</h1>
        <button type="button" id="primary-action">${escapeHtml(spec.primaryAction)}</button>
        <button type="button" id="background-shared">${escapeHtml(spec.sharedAction)}</button>
        <button type="button" id="dialog-trigger">${escapeHtml(spec.dialogTrigger)}</button>
      </header>
      <main>
        <p>${escapeHtml(spec.summary)}</p>
        <form>
          <label>${escapeHtml(spec.typeTarget)} <input id="type-target" aria-label="${escapeHtml(spec.typeTarget)}" /></label>
          <label>${escapeHtml(spec.asyncSearchLabel)} <input id="async-search" type="search" aria-label="${escapeHtml(spec.asyncSearchLabel)}" /></label>
          <div id="async-results" role="listbox" aria-label="Search hits"></div>
        </form>
        <section>
          <div>
            <span id="combo-label">${escapeHtml(spec.comboboxLabel)}</span>
            <button type="button" id="spa-combobox" role="combobox" aria-labelledby="combo-label" aria-expanded="false" aria-controls="spa-listbox">${escapeHtml(spec.comboboxDefault)}</button>
            <ul id="spa-listbox" role="listbox" hidden>${options}</ul>
          </div>
          <button type="button" id="spa-switch" role="switch" aria-checked="${spec.switchInitial ? "true" : "false"}" aria-label="${escapeHtml(spec.switchLabel)}">${escapeHtml(spec.switchLabel)}</button>
          <div id="spa-checkbox" role="checkbox" tabindex="0" aria-checked="${spec.checkboxInitial ? "true" : "false"}" aria-label="${escapeHtml(spec.checkboxLabel)}">${escapeHtml(spec.checkboxLabel)}</div>
        </section>
        <section>
          <div role="tablist" aria-label="Page sections">${tabs}</div>
          ${panels}
        </section>
        <section class="menu-wrap">
          <button type="button" id="menu-trigger" aria-haspopup="menu" aria-expanded="false">${escapeHtml(spec.menuTrigger)}</button>
          <div id="spa-menu" role="menu" hidden>${menuItems}</div>
        </section>
        <section>
          <div id="spa-editor" role="textbox" contenteditable="true" aria-label="${escapeHtml(spec.editorLabel)}"></div>
        </section>
        <section>
          <vtb-widget id="spa-widget"></vtb-widget>
        </section>
        <section>
          <button type="button" id="high-risk" data-high-risk="true">${escapeHtml(spec.highRiskLabel)}</button>
        </section>
        <div class="spacer" aria-hidden="true"></div>
        <button type="button" id="scroll-target">${escapeHtml(spec.scrollTarget)}</button>
      </main>
    </div>
    <div id="spa-backdrop" hidden></div>
    <div id="spa-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" hidden>
      <h2 id="dialog-title">${escapeHtml(spec.dialogTitle)}</h2>
      <button type="button" id="dialog-shared">${escapeHtml(spec.sharedAction)}</button>
      <button type="button" id="dialog-confirm">${escapeHtml(spec.dialogConfirm)}</button>
      <button type="button" id="dialog-close">Close Dialog</button>
    </div>
    ${runtimeScript(spec)}
  </body>
</html>
`;
}
