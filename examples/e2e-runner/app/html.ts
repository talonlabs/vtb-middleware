import type { AppPageState } from "./model.ts";
import { APP_TITLE } from "./labels.ts";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderAppHtml(page: AppPageState): string {
  const fields = page.elements
    .filter((element) => element.role === "textbox")
    .map((element) => {
      const id = element.attributes.id ?? element.elementId;
      const type = element.attributes.type === "password" ? "password" : "text";
      return `<label for="${escapeHtml(id)}">${escapeHtml(element.accessibleName)}</label>
      <input id="${escapeHtml(id)}" name="${escapeHtml(id)}" type="${type}" aria-label="${escapeHtml(element.accessibleName)}" value="${escapeHtml(element.value)}" />`;
    })
    .join("\n      ");

  const buttons = page.elements
    .filter((element) => element.role === "button")
    .map((element) => {
      const id = element.attributes.id ?? element.elementId;
      return `<button id="${escapeHtml(id)}" type="button">${escapeHtml(element.accessibleName)}</button>`;
    })
    .join("\n      ");

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(page.title || APP_TITLE)}</title>
    <style>
      body { font-family: sans-serif; margin: 24px; }
      label, input, button { display: inline-block; margin: 6px; }
      #status { margin-top: 16px; font-weight: 600; }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(APP_TITLE)}</h1>
    <form id="login-form">
      ${fields}
      ${buttons}
    </form>
    <p id="status" data-status="${escapeHtml(page.status)}">${escapeHtml(page.status)}</p>
    <script>
      const status = document.getElementById("status");
      const setStatus = (value, title) => {
        status.dataset.status = value;
        status.textContent = value;
        if (title) document.title = title;
      };
      document.getElementById("search")?.addEventListener("click", () => {
        setStatus("searched:" + (document.getElementById("query")?.value || ""), "Search results");
      });
      document.getElementById("search-zh")?.addEventListener("click", () => {
        setStatus("searched:" + (document.getElementById("query-zh")?.value || ""), "Search results");
      });
      document.getElementById("login")?.addEventListener("click", () => setStatus("logged-in", "Signed in"));
      document.getElementById("login-zh")?.addEventListener("click", () => setStatus("logged-in", "Signed in"));
      document.getElementById("checkout")?.addEventListener("click", () => setStatus("checked-out", "Checkout complete"));
      document.getElementById("checkout-zh")?.addEventListener("click", () => setStatus("checked-out", "Checkout complete"));
      document.getElementById("delete")?.addEventListener("click", () => setStatus("deleted", "Account deleted"));
      document.getElementById("delete-zh")?.addEventListener("click", () => setStatus("deleted", "Account deleted"));
      for (const id of ["save-left", "save-right", "save-zh-left", "save-zh-right"]) {
        document.getElementById(id)?.addEventListener("click", () => setStatus("saved:" + id, "Saved"));
      }
    </script>
  </body>
</html>`;
}
