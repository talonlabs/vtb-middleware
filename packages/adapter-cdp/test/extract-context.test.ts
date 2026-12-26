import { createServer, type Server } from "node:http";
import { parseDOMSnapshot } from "@talonlabs/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CdpBrowserAdapter, findChromeExecutable } from "../src/index.ts";

const HTML = `<!DOCTYPE html>
<html lang="en">
  <body>
    <nav><a href="/docs/html">HTML</a></nav>
    <main>
      <a href="/docs/html">HTML</a>
      <ul>
        <li><input type="checkbox" aria-label="Toggle Todo" /><label>Buy milk</label></li>
        <li><input type="checkbox" aria-label="Toggle Todo" /><label>Walk dog</label></li>
      </ul>
    </main>
    <footer><a href="/docs/html">HTML</a></footer>
    <div>
      <button type="button" id="html-menu" aria-expanded="false">HTML menu</button>
      <div style="display:none"><a href="/docs/svg">SVG</a></div>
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

const FIXTURES: Record<string, string> = {
  "/": HTML,
  "/duplicate-ids": DUPLICATE_ID_HTML,
  "/non-modal": NON_MODAL_DIALOG_HTML,
  "/counter-names": COUNTER_NAME_HTML,
};

// Each test launches headless Chrome, which can exceed Vitest's 5s default on shared CI runners.
describe("CDP snapshot href, landmark, row, and collapsed context", { timeout: 20_000 }, () => {
  let server: Server;
  let url: string;
  let executable: string | null = null;

  beforeAll(async () => {
    executable = await findChromeExecutable();
    if (!executable) {
      return;
    }
    server = createServer((request, response) => {
      const path = request.url?.split("?")[0] ?? "/";
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(FIXTURES[path] ?? HTML);
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Failed to bind CDP extract fixture server.");
    }
    url = `http://127.0.0.1:${address.port}/`;
  });

  afterAll(async () => {
    if (!server) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("captures resolved href, landmarks, row labels, and collapsed disclosure items", async () => {
    if (!executable) {
      return;
    }
    const adapter = new CdpBrowserAdapter({ executable });
    await adapter.connect({ sessionId: "sess_cdp_extract_ctx", headless: true });
    await adapter.executeAction(
      { type: "navigate", url },
      { sessionId: "sess_cdp_extract_ctx", intentId: "intent_cdp_extract_ctx", actionId: "act_nav" },
    );
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_cdp_extract_ctx" }));
    const htmlLinks = snapshot.elements.filter((element) => element.accessibleName === "HTML" && element.role === "link");
    expect(htmlLinks.length).toBeGreaterThanOrEqual(3);
    expect(htmlLinks.every((element) => (element.href ?? "").includes("docs/html"))).toBe(true);
    expect(snapshot.elements.some((element) => element.landmark === "main")).toBe(true);
    expect(snapshot.elements.some((element) => element.landmark === "footer")).toBe(true);
    const toggles = snapshot.elements.filter((element) => element.accessibleName === "Toggle Todo");
    expect(toggles.map((element) => element.attributes["data-row-label"]).sort()).toEqual(["Buy milk", "Walk dog"]);
    const svg = snapshot.elements.find((element) => element.accessibleName === "SVG");
    expect(svg?.attributes["data-vtb-collapsed"]).toBe("true");
    await adapter.disconnect();
  });

  it("uniquifies elementIds when HTML ids are duplicated", async () => {
    if (!executable) {
      return;
    }
    const adapter = new CdpBrowserAdapter({ executable });
    await adapter.connect({ sessionId: "sess_cdp_dup_ids", headless: true });
    await adapter.executeAction(
      { type: "navigate", url: `${url}duplicate-ids` },
      { sessionId: "sess_cdp_dup_ids", intentId: "intent_cdp_dup_ids", actionId: "act_nav_dup" },
    );
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_cdp_dup_ids" }));
    const elementIds = snapshot.elements.map((element) => element.elementId);
    expect(new Set(elementIds).size).toBe(elementIds.length);
    const city = snapshot.elements.find((element) => element.accessibleName === "City");
    const zip = snapshot.elements.find((element) => element.accessibleName === "Zip");
    expect(city?.elementId).not.toBe(zip?.elementId);
    const suggestions = snapshot.elements.filter((element) => element.accessibleName.startsWith("Suggestion"));
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]?.elementId).not.toBe(suggestions[1]?.elementId);
    await adapter.disconnect();
  });

  it("does not hide page controls behind an aria-modal=false dialog", async () => {
    if (!executable) {
      return;
    }
    const adapter = new CdpBrowserAdapter({ executable });
    await adapter.connect({ sessionId: "sess_cdp_non_modal", headless: true });
    await adapter.executeAction(
      { type: "navigate", url: `${url}non-modal` },
      { sessionId: "sess_cdp_non_modal", intentId: "intent_cdp_non_modal", actionId: "act_nav_modal" },
    );
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_cdp_non_modal" }));
    const search = snapshot.elements.find(
      (element) => element.role === "searchbox" || element.accessibleName === "Search",
    );
    expect(search).toBeDefined();
    expect(search?.visible).toBe(true);
    expect(snapshot.elements.some((element) => element.accessibleName === "Dialog action")).toBe(true);
    await adapter.disconnect();
  });

  it("skips aria-hidden counters and spaces adjacent accessible-name parts", async () => {
    if (!executable) {
      return;
    }
    const adapter = new CdpBrowserAdapter({ executable });
    await adapter.connect({ sessionId: "sess_cdp_counter_names", headless: true });
    await adapter.executeAction(
      { type: "navigate", url: `${url}counter-names` },
      { sessionId: "sess_cdp_counter_names", intentId: "intent_cdp_counter_names", actionId: "act_nav_names" },
    );
    const snapshot = parseDOMSnapshot(await adapter.captureSnapshot({ sessionId: "sess_cdp_counter_names" }));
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
});
