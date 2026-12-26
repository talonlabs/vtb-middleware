import type { LiveWebSite } from "./types.js";

/**
 * Phase 14A live-website corpus.
 * Sites were probed from headless Chromium on this VM; W3C APG and Cloudflare-gated
 * surfaces are intentionally omitted so the baseline reflects reachable production pages.
 */
export const LIVE_WEB_SITES: readonly LiveWebSite[] = [
  // Group A — real Chinese websites
  {
    id: "zh-wikipedia",
    name: "Chinese Wikipedia",
    startUrl: "https://zh.wikipedia.org/wiki/Wikipedia:%E9%A6%96%E9%A1%B5",
    summary: "Chinese Wikipedia main page with search and navigation.",
    split: "core",
    domainGroup: "chinese-web",
  },
  {
    id: "mdn-zh",
    name: "MDN Web Docs (zh-CN)",
    startUrl: "https://developer.mozilla.org/zh-CN/",
    summary: "Chinese MDN home with HTML/CSS/JavaScript technology cards.",
    split: "core",
    domainGroup: "chinese-web",
  },
  {
    id: "runoob",
    name: "Runoob tutorials",
    startUrl: "https://www.runoob.com/",
    summary: "Chinese tutorial portal with dense category cards and English topic labels.",
    split: "core",
    domainGroup: "chinese-web",
  },
  {
    id: "vue-cn",
    name: "Vue.js Chinese docs",
    startUrl: "https://cn.vuejs.org/",
    summary: "Chinese Vue landing page with docs and playground navigation.",
    split: "core",
    domainGroup: "chinese-web",
  },
  {
    id: "react-zh",
    name: "React Chinese docs",
    startUrl: "https://zh-hans.react.dev/",
    summary: "Held-out Chinese React docs with Learn/Reference/Community tabs.",
    split: "held-out",
    domainGroup: "chinese-web",
  },
  {
    id: "python-zh",
    name: "Python docs (zh-CN)",
    startUrl: "https://docs.python.org/zh-cn/3/",
    summary: "Held-out Chinese Python documentation index.",
    split: "held-out",
    domainGroup: "chinese-web",
  },

  // Group B — ecommerce, forms, tables, interactive apps
  {
    id: "todomvc",
    name: "Playwright TodoMVC",
    startUrl: "https://demo.playwright.dev/todomvc/#/",
    summary: "React TodoMVC demo with add, toggle, filter, and delete controls.",
    split: "core",
    domainGroup: "ecommerce-forms-tables",
  },
  {
    id: "books-toscrape",
    name: "Books to Scrape",
    startUrl: "https://books.toscrape.com/",
    summary: "Public ecommerce sandbox with category navigation and product cards.",
    split: "core",
    domainGroup: "ecommerce-forms-tables",
  },
  {
    id: "demoblaze",
    name: "Demoblaze store",
    startUrl: "https://www.demoblaze.com/",
    summary: "Demo ecommerce store with category filters, product cards, and cart.",
    split: "core",
    domainGroup: "ecommerce-forms-tables",
  },
  {
    id: "the-internet",
    name: "the-internet.herokuapp.com",
    startUrl: "https://the-internet.herokuapp.com/",
    summary: "Interactive QA playground with login, dropdown, and sortable tables.",
    split: "core",
    domainGroup: "ecommerce-forms-tables",
  },
  {
    id: "datatables",
    name: "DataTables zero-config",
    startUrl: "https://datatables.net/examples/basic_init/zero_configuration.html",
    summary: "Held-out interactive DataTables example with sorting and pagination.",
    split: "held-out",
    domainGroup: "ecommerce-forms-tables",
  },
  {
    id: "expandtesting",
    name: "ExpandTesting form validation",
    startUrl: "https://practice.expandtesting.com/form-validation",
    summary: "Held-out practice form with Contact Name, validation, and submit.",
    split: "held-out",
    domainGroup: "ecommerce-forms-tables",
  },

  // Group C — English docs, developer, and community sites
  {
    id: "wikipedia",
    name: "Wikipedia",
    startUrl: "https://en.wikipedia.org/wiki/Main_Page",
    summary: "Public encyclopedia with search, article tabs, and long-page scrolling.",
    split: "core",
    domainGroup: "docs-community",
  },
  {
    id: "mdn",
    name: "MDN Web Docs",
    startUrl: "https://developer.mozilla.org/en-US/",
    summary: "Documentation home with technology landing links.",
    split: "core",
    domainGroup: "docs-community",
  },
  {
    id: "github",
    name: "GitHub microsoft/playwright",
    startUrl: "https://github.com/microsoft/playwright",
    summary: "Public repository with Code, Issues, and Pull requests navigation.",
    split: "core",
    domainGroup: "docs-community",
  },
  {
    id: "hacker-news",
    name: "Hacker News",
    startUrl: "https://news.ycombinator.com/",
    summary: "Link-heavy news index with new, past, comments, and ask sections.",
    split: "core",
    domainGroup: "docs-community",
  },
  {
    id: "playwright-docs",
    name: "Playwright docs",
    startUrl: "https://playwright.dev/docs/intro",
    summary: "Modern documentation site with sidebar links and product tabs.",
    split: "core",
    domainGroup: "docs-community",
  },
  {
    id: "python-docs",
    name: "Python docs",
    startUrl: "https://docs.python.org/3/",
    summary: "Held-out English Python documentation index.",
    split: "held-out",
    domainGroup: "docs-community",
  },
  {
    id: "react-dev",
    name: "React docs",
    startUrl: "https://react.dev/",
    summary: "Held-out React documentation landing page.",
    split: "held-out",
    domainGroup: "docs-community",
  },
  {
    id: "typescript",
    name: "TypeScript",
    startUrl: "https://www.typescriptlang.org/",
    summary: "Held-out TypeScript marketing/docs home with Download and Docs links.",
    split: "held-out",
    domainGroup: "docs-community",
  },
];

export function getLiveWebSite(siteId: string): LiveWebSite | undefined {
  return LIVE_WEB_SITES.find((site) => site.id === siteId);
}
