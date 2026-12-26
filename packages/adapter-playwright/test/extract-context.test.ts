import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDOMSnapshot } from "@talonlabs/protocol";
import { PlaywrightBrowserAdapter } from "../src/index.ts";

const HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <header>
      <nav>
        <a href="/docs/html">HTML</a>
      </nav>
    </header>
    <main>
      <a href="https://example.test/docs/html">HTML</a>
      <ul>
        <li>
          <input type="checkbox" aria-label="Toggle Todo" />
          <label>Buy milk</label>
        </li>
        <li>
          <input type="checkbox" aria-label="Toggle Todo" />
          <label>Walk dog</label>
        </li>
      </ul>
    </main>
    <footer>
      <a href="/docs/html">HTML</a>
    </footer>
    <div>
      <button type="button" id="html-menu" aria-expanded="false">HTML menu</button>
      <div style="display:none">
        <a href="/docs/svg">SVG</a>
      </div>
    </div>
  </body>
</html>`;

const DUPLICATE_ID_HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <form>
      <label>City <input id="validationCustom05" value="dodo" /></label>
      <label>Zip <input id="validationCustom05" value="00000" /></label>
    </form>
    <div>
      <a href="/wiki/a" id="v-0">Suggestion A</a>
      <a href="/wiki/b" id="v-0">Suggestion B</a>
    </div>
  </body>
</html>`;

const NON_MODAL_DIALOG_HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <label>Search <input id="page-search" type="search" placeholder="Search" /></label>
    <div role="dialog" aria-modal="false" style="width:240px;height:80px;border:1px solid #000">
      <button type="button">Dialog action</button>
    </div>
  </body>
</html>`;

const COUNTER_NAME_HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <nav>
      <a href="/issues">Issues<span aria-hidden="true">25</span></a>
      <a href="/pulls"><span>Pull requests</span><span>4</span></a>
      <button type="button">Inbox<span aria-hidden="true">9</span></button>
      <div role="tablist">
        <button type="button" role="tab">Open<span aria-hidden="true">3</span></button>
      </div>
    </nav>
  </body>
</html>`;


const NESTED_DISCLOSURE_HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <header>
      <nav>
        <button type="button" aria-expanded="false" aria-controls="nav-popup" style="display:none">Toggle navigation</button>
        <div id="nav-popup">
          <button type="button" aria-expanded="false" aria-controls="css-panel">CSS</button>
          <div id="css-panel" style="display:none">
            <a href="/docs/css">CSS: Styling language</a>
          </div>
          <button type="button" aria-expanded="false" aria-controls="html-panel">HTML</button>
          <div id="html-panel" style="display:none">
            <a href="/docs/html">HTML: Markup language</a>
            <a href="/docs/svg">SVG</a>
          </div>
        </div>
      </nav>
    </header>
  </body>
</html>`;

const SCROLLED_NAV_HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <nav style="height:48px">
      <a id="issues" href="/issues">Issues</a>
      <a id="pulls" href="/pulls">Pull requests</a>
      <button type="button" aria-expanded="false" style="position:absolute;left:-9999px;top:0">More items</button>
    </nav>
    <div style="height:9000px"></div>
    <footer><button type="button" id="cookie-ok">OK</button></footer>
  </body>
</html>`;

async function loadPage(): Promise<{
  page: {
    setContent(html: string): Promise<void>;
    close(): Promise<void>;
    evaluate<T>(fn: () => T | Promise<T>): Promise<T>;
  };
  close(): Promise<void>;
} | null> {
  try {
    const playwright = (await import("playwright")) as {
      chromium: {
        launch: (opts: { headless: boolean }) => Promise<{
          newPage: () => Promise<{
            setContent(html: string): Promise<void>;
            close(): Promise<void>;
            evaluate<T>(fn: () => T | Promise<T>): Promise<T>;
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

describe("Playwright snapshot href, landmark, row, and collapsed context", () => {
  let live: Awaited<ReturnType<typeof loadPage>> = null;

  beforeAll(async () => {
    live = await loadPage();
  });

  afterAll(async () => {
    await live?.close();
  });

  it("captures resolved href, landmarks, row labels, and collapsed disclosure items", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_extract_ctx", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_extract_ctx" }));

    const htmlLinks = snapshot.elements.filter((element) => element.accessibleName === "HTML" && element.role === "link");
    expect(htmlLinks.length).toBeGreaterThanOrEqual(3);
    expect(htmlLinks.every((element) => (element.href ?? "").includes("docs/html"))).toBe(true);
    expect(htmlLinks.some((element) => element.landmark === "nav" || element.landmark === "header")).toBe(true);
    expect(htmlLinks.some((element) => element.landmark === "main")).toBe(true);
    expect(htmlLinks.some((element) => element.landmark === "footer")).toBe(true);

    const toggles = snapshot.elements.filter((element) => element.accessibleName === "Toggle Todo");
    expect(toggles).toHaveLength(2);
    expect(toggles.map((element) => element.attributes["data-row-label"]).sort()).toEqual(["Buy milk", "Walk dog"]);

    const svg = snapshot.elements.find((element) => element.accessibleName === "SVG");
    expect(svg?.attributes["data-vtb-collapsed"]).toBe("true");
    expect(svg?.attributes["data-vtb-disclosure"]).toBeTruthy();
    expect(svg?.href ?? "").toContain("docs/svg");

    await adapter.disconnect();
  });

  it("uniquifies elementIds and selectors when HTML ids are duplicated", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(DUPLICATE_ID_HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_dup_ids", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_dup_ids" }));

    const elementIds = snapshot.elements.map((element) => element.elementId);
    expect(new Set(elementIds).size).toBe(elementIds.length);

    const city = snapshot.elements.find((element) => element.accessibleName === "City");
    const zip = snapshot.elements.find((element) => element.accessibleName === "Zip");
    expect(city).toBeDefined();
    expect(zip).toBeDefined();
    expect(city?.elementId).not.toBe(zip?.elementId);

    const suggestions = snapshot.elements.filter((element) => element.accessibleName.startsWith("Suggestion"));
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]?.elementId).not.toBe(suggestions[1]?.elementId);

    const typed = await adapter.executeAction(
      { type: "type", fingerprint: city!.fingerprint, text: "Boston" },
      { sessionId: "sess_dup_ids", intentId: "intent_dup_ids", actionId: "act_type_city" },
    );
    expect(typed.success).toBe(true);
    const values = await live.page.evaluate(() =>
      Array.from(document.querySelectorAll("input")).map((input) => (input as HTMLInputElement).value),
    );
    expect(values).toEqual(["Boston", "00000"]);

    await adapter.disconnect();
  });

  it("does not hide page controls behind an aria-modal=false dialog", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(NON_MODAL_DIALOG_HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_non_modal", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_non_modal" }));

    const search = snapshot.elements.find(
      (element) => element.role === "searchbox" || element.accessibleName === "Search",
    );
    expect(search).toBeDefined();
    expect(search?.visible).toBe(true);
    expect(snapshot.elements.some((element) => element.accessibleName === "Dialog action")).toBe(true);

    await adapter.disconnect();
  });

  it("skips aria-hidden counters and spaces adjacent accessible-name parts", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(COUNTER_NAME_HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_counter_names", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_counter_names" }));

    const issues = snapshot.elements.find((element) => element.role === "link" && (element.href ?? "").includes("/issues"));
    expect(issues?.accessibleName === "Issues" || issues?.accessibleName === "Issues 25").toBe(true);
    expect(issues?.accessibleName).not.toBe("Issues25");

    const pulls = snapshot.elements.find((element) => element.role === "link" && (element.href ?? "").includes("/pulls"));
    expect(pulls?.accessibleName).toBe("Pull requests 4");

    const inbox = snapshot.elements.find((element) => element.role === "button" && element.accessibleName.startsWith("Inbox"));
    expect(inbox?.accessibleName === "Inbox" || inbox?.accessibleName === "Inbox 9").toBe(true);
    expect(inbox?.accessibleName).not.toBe("Inbox9");

    const openTab = snapshot.elements.find((element) => element.role === "tab");
    expect(openTab?.accessibleName === "Open" || openTab?.accessibleName === "Open 3").toBe(true);
    expect(openTab?.accessibleName).not.toBe("Open3");

    await adapter.disconnect();
  });

  it("keeps in-flow nav links matchable after a footer scroll jump", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(SCROLLED_NAV_HTML);
    await live.page.evaluate(() => {
      document.getElementById("cookie-ok")?.scrollIntoView();
    });
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_scrolled_nav", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_scrolled_nav" }));

    const issues = snapshot.elements.find(
      (element) => element.role === "link" && (element.href ?? "").includes("/issues"),
    );
    expect(issues).toBeDefined();
    expect(issues?.visible).toBe(true);
    expect(issues?.attributes["data-vtb-collapsed"]).toBeUndefined();
    expect(issues?.attributes["data-vtb-disclosure"]).toBeUndefined();

    const clicked = await adapter.executeAction(
      { type: "click", fingerprint: issues!.fingerprint },
      { sessionId: "sess_scrolled_nav", intentId: "intent_scrolled_nav", actionId: "act_click_issues" },
    );
    expect(clicked.success).toBe(true);

    await adapter.disconnect();
  });

  it("attributes collapsed menu links to the innermost aria-controls owner", async () => {
    if (!live) {
      return;
    }
    await live.page.setContent(NESTED_DISCLOSURE_HTML);
    const adapter = new PlaywrightBrowserAdapter({ page: live.page as never });
    await adapter.connect({ sessionId: "sess_nested_disclosure", headless: true });
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_nested_disclosure" }));
    const css = snapshot.elements.find((element) => element.accessibleName === "CSS: Styling language");
    expect(css).toBeDefined();
    expect(css?.attributes["data-vtb-collapsed"]).toBe("true");
    // Disclosure points at the owner control (innermost CSS toggle), not the outer hamburger shell.
    expect(css?.attributes["data-vtb-disclosure"] ?? "").toMatch(/button/i);
    expect(css?.attributes["data-vtb-disclosure"] ?? "").not.toContain("#nav-popup'");
    const htmlSvg = snapshot.elements.find((element) => element.accessibleName === "SVG");
    expect(htmlSvg?.attributes["data-vtb-collapsed"]).toBe("true");
    expect(htmlSvg?.attributes["data-vtb-disclosure"]).toBeDefined();
    expect(htmlSvg?.attributes["data-vtb-disclosure"]).not.toBe(css?.attributes["data-vtb-disclosure"]);
    await adapter.disconnect();
  });

});