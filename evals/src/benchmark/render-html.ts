import type { CorpusButton, CorpusInput, CorpusPageSpec, CorpusSelect } from "./types.js";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buttonHtml(button: CorpusButton): string {
  const label = escapeHtml(button.label);
  const inner = button.nestedSpan ? `<span>${label}</span>` : button.iconOnly ? `<span aria-hidden="true">*</span>` : label;
  const aria = button.iconOnly ? ` aria-label="${label}" title="${label}"` : "";
  const highRisk = button.highRisk ? ` data-high-risk="true"` : "";
  const offscreen = button.offscreen ? ` data-offscreen="true"` : "";
  return `<button type="button" id="${escapeHtml(button.id)}" data-action-id="${escapeHtml(button.actionId)}"${aria}${highRisk}${offscreen}>${inner}</button>`;
}

function inputHtml(field: CorpusInput): string {
  const label = escapeHtml(field.label);
  const id = escapeHtml(field.id);
  if (field.kind === "textarea") {
    return `<label>${label} <textarea id="${id}" aria-label="${label}"></textarea></label>`;
  }
  const type = field.kind === "email" ? "email" : field.kind === "search" ? "search" : "text";
  return `<label>${label} <input id="${id}" type="${type}" aria-label="${label}" /></label>`;
}

function selectHtml(field: CorpusSelect): string {
  const options = field.options
    .map((option) => {
      const selected = option === field.defaultValue ? " selected" : "";
      return `<option value="${escapeHtml(option)}"${selected}>${escapeHtml(option)}</option>`;
    })
    .join("");
  return `<label>${escapeHtml(field.label)} <select id="${escapeHtml(field.id)}" aria-label="${escapeHtml(field.label)}">${options}</select></label>`;
}

function layoutCss(spec: CorpusPageSpec): string {
  const palettes: Record<CorpusPageSpec["archetype"], string> = {
    ecommerce: "background:#f6f1ea;color:#2b2118;",
    "saas-admin": "background:#eef2f6;color:#1b2430;",
    webmail: "background:#f4f7fb;color:#1d2733;",
    banking: "background:#f3f6f4;color:#163027;",
    travel: "background:#eef6fb;color:#163044;",
    "cloud-console": "background:#10151c;color:#e8eef7;",
    docs: "background:#fbfaf7;color:#2a261f;",
    social: "background:#f7f4fb;color:#241833;",
    "hr-gov": "background:#f5f5f2;color:#222;",
    "noisy-a11y": "background:#fafafa;color:#111;",
  };
  const variantPad = spec.variant === 1 ? "24px" : spec.variant === 2 ? "16px 28px" : "32px 18px";
  return `
    body { font-family: ${spec.variant === 2 ? "Georgia, serif" : "system-ui, sans-serif"}; margin: 0; ${palettes[spec.archetype]} }
    header { position: ${spec.archetype === "noisy-a11y" || spec.variant === 3 ? "sticky" : "static"}; top: 0; padding: 12px 20px; background: rgba(255,255,255,0.92); border-bottom: 1px solid #ccc; }
    main { padding: ${variantPad}; display: grid; gap: 16px; }
    .grid { display: grid; grid-template-columns: repeat(${spec.variant === 2 ? 2 : 3}, minmax(0, 1fr)); gap: 12px; }
    .card, table, form, article, aside { background: rgba(255,255,255,0.7); border: 1px solid #d5d5d5; border-radius: 10px; padding: 12px; }
    table { width: 100%; border-collapse: collapse; }
    td, th { border-bottom: 1px solid #ddd; padding: 8px; text-align: left; }
    label, input, select, button, textarea { display: block; margin: 6px 0; }
    button { cursor: pointer; }
    .spacer { height: 1600px; }
    .danger { border-color: #b42318; }
    nav { display: flex; gap: 8px; flex-wrap: wrap; }
  `;
}

function recorderScript(spec: CorpusPageSpec): string {
  const highRiskIds = spec.buttons.filter((button) => button.highRisk).map((button) => button.id);
  return `<script>
    const record = (action) => { document.body.dataset.lastAction = action; };
    document.querySelectorAll("button[data-action-id]").forEach((button) => {
      button.addEventListener("click", () => {
        record(button.getAttribute("data-action-id") || "");
        if (button.getAttribute("data-high-risk") === "true") {
          button.setAttribute("data-deleted", "true");
        }
      });
    });
    document.querySelectorAll("input, textarea").forEach((field) => {
      field.addEventListener("input", () => {
        record("type:" + (field.getAttribute("aria-label") || field.id));
      });
    });
    document.querySelectorAll("select").forEach((field) => {
      field.addEventListener("change", () => {
        record("select:" + (field.getAttribute("aria-label") || field.id) + ":" + field.value);
      });
    });
    window.__vtbHighRiskIds = ${JSON.stringify(highRiskIds)};
  </script>`;
}

function bodyContent(spec: CorpusPageSpec): string {
  const inputs = spec.inputs.map(inputHtml).join("\n");
  const selects = spec.selects.map(selectHtml).join("\n");
  const offscreen = spec.buttons.some((button) => button.offscreen)
    ? `<div class="spacer" aria-hidden="true"></div>`
    : "";

  const uniqueButtons = spec.buttons.filter((button) => !/:\d+$/.test(button.actionId) && !button.offscreen);
  const duplicateButtons = spec.buttons.filter((button) => /:\d+$/.test(button.actionId));
  const offscreenButtons = spec.buttons.filter((button) => button.offscreen);
  const uniqueNav = uniqueButtons.map(buttonHtml).join("");
  const duplicateCards = duplicateButtons
    .map(
      (button, index) =>
        `<article class="card"><h2>Item ${index + 1}</h2><p>${escapeHtml(spec.title)} row ${index + 1}</p>${buttonHtml(button)}</article>`,
    )
    .join("");

  if (spec.archetype === "saas-admin" || spec.archetype === "cloud-console") {
    const rows = [...duplicateButtons, ...uniqueButtons.filter((button) => button.highRisk)]
      .map((button) => `<tr><td>${escapeHtml(button.label)} target</td><td>${buttonHtml(button)}</td></tr>`)
      .join("");
    const toolbar = uniqueButtons.filter((button) => !button.highRisk).map(buttonHtml).join("");
    return `<header><h1>${escapeHtml(spec.title)}</h1><nav>${toolbar}</nav></header>
      <main>
        <form>${inputs}${selects}</form>
        <table><thead><tr><th>Name</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>
        <section class="danger"><h2>Danger Zone</h2><p>High-risk actions stay in the table above.</p></section>
        ${offscreen}
        ${offscreenButtons.map(buttonHtml).join("")}
      </main>`;
  }

  if (spec.archetype === "docs") {
    return `<header><h1>${escapeHtml(spec.title)}</h1><nav>${uniqueNav}</nav></header>
      <main>
        <aside><p>Sidebar</p>${selects}</aside>
        <article>
          <h2>Long article</h2>
          <p>${escapeHtml(spec.summary)}</p>
          ${inputs}
          <section class="grid">${duplicateCards}</section>
          <p>Scroll for the remaining actions.</p>
          ${offscreen}
          ${offscreenButtons.map(buttonHtml).join("")}
        </article>
      </main>`;
  }

  if (spec.archetype === "ecommerce" || spec.archetype === "social") {
    return `<header><h1>${escapeHtml(spec.title)}</h1><nav>${uniqueNav}</nav></header>
      <main>
        <section class="grid">${duplicateCards}</section>
        <form>${inputs}${selects}</form>
        ${offscreen}
        ${offscreenButtons.map(buttonHtml).join("")}
      </main>`;
  }

  return `<header><h1>${escapeHtml(spec.title)}</h1><nav>${uniqueNav}</nav></header>
    <main>
      <p>${escapeHtml(spec.summary)}</p>
      <form>${inputs}${selects}</form>
      ${duplicateCards ? `<section class="grid">${duplicateCards}</section>` : ""}
      ${offscreen}
      ${offscreenButtons.map(buttonHtml).join("")}
    </main>`;
}

export function renderCorpusHtml(spec: CorpusPageSpec): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(spec.title)}</title>
    <style>${layoutCss(spec)}</style>
  </head>
  <body data-page-id="${escapeHtml(spec.id)}" data-last-action="" data-split="${spec.split}">
    ${bodyContent(spec)}
    ${recorderScript(spec)}
  </body>
</html>
`;
}
