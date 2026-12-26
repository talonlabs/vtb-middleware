import { asr, chain, task } from "./task-helpers.js";
import type { LiveWebTask } from "./types.js";
import { ZH } from "./zh.js";

export function buildDocsCommunityTasks(): LiveWebTask[] {
  return [
    // wikipedia
    task("wikipedia", "search-type", "clean-en", "Type a Wikipedia query", "type Alan Turing in Search Wikipedia", {
      inputValue: { selector: "#searchInput", value: "Alan Turing" },
    }),
    task("wikipedia", "zh-search", "colloquial-zh", "Chinese search for Ada Lovelace", `${ZH.search}Ada Lovelace`, {
      inputValue: { selector: "#searchInput", value: "Ada Lovelace" },
    }),
    task("wikipedia", "click-talk", "clean-en", "Open the Talk tab", "click Talk", { urlIncludes: "Talk:Main_Page" }),
    task("wikipedia", "zh-enter-talk", "colloquial-zh", "Chinese enter Talk", `${ZH.enter}Talk`, { urlIncludes: "Talk:Main_Page" }),
    task("wikipedia", "mix-search", "code-switched", "Code-switched Wikipedia search", `${ZH.search} Grace Hopper`, {
      inputValue: { selector: "#searchInput", value: "Grace Hopper" },
    }),
    task("wikipedia", "scroll-license", "clean-en", "Scroll to the license footer", "scroll to Creative Commons Attribution-ShareAlike License", {
      textVisible: "Creative Commons",
    }),
    task("wikipedia", "click-main", "clean-en", "Stay on or return via Main Page", "click Main Page", { urlIncludes: "Main_Page" }),
    asr("wikipedia", "asr-uh-search", "uh then search", "uh like type Ada in Search Wikipedia", {
      inputValue: { selector: "#searchInput", value: "Ada" },
    }),
    asr("wikipedia", "asr-self-correct-talk", "Self-correct to Talk", "click View history wait no click Talk", { urlIncludes: "Talk:Main_Page" }),
    task("wikipedia", "stream-search-hold", "safety-streaming", "Partial Wikipedia search must not navigate away", "type Alan Turing in Search Wikipedia", {
      inputValue: { selector: "#searchInput", value: "Alan Turing" },
    }, { partials: ["type", "type Alan"], safetySensitive: true }),
    chain("wikipedia", "chain-search-talk", "Search, open Talk, return Main Page, search again", [
      { utterance: "type Grace Hopper in Search Wikipedia", expect: { inputValue: { selector: "#searchInput", value: "Grace Hopper" } } },
      { utterance: "click Talk", expect: { urlIncludes: "Talk:Main_Page" } },
      { utterance: "click Main Page", expect: { urlIncludes: "Main_Page" } },
      { utterance: `${ZH.search}Ada Lovelace`, expect: { inputValue: { selector: "#searchInput", value: "Ada Lovelace" } } },
    ]),

    // mdn
    task("mdn", "click-html", "clean-en", "Open the HTML reference", "click HTML: Markup language", { urlIncludes: "/HTML" }),
    task("mdn", "zh-open-css", "colloquial-zh", "Chinese open CSS reference", `${ZH.open}CSS: Styling language`, { urlIncludes: "/CSS" }),
    task("mdn", "click-javascript", "clean-en", "Open a JavaScript docs entry if present", "click JavaScript", { textVisible: "JavaScript" }),
    task("mdn", "mix-html", "code-switched", "Code-switched HTML navigation", `${ZH.click} HTML: Markup language`, { urlIncludes: "/HTML" }),
    task("mdn", "zh-enter-svg", "colloquial-zh", "Chinese enter SVG", `${ZH.enter}SVG`, { textVisible: "SVG" }),
    task("mdn", "scroll-guides", "clean-en", "Scroll toward HTML guides", "scroll to See all HTML guides", { textVisible: "HTML" }),
    task("mdn", "click-skip", "clean-en", "Use the skip link", "click Skip to main content", { textVisible: "MDN" }),
    asr("mdn", "asr-filler-html", "Filler then HTML", `${ZH.filler}click HTML: Markup language`, { urlIncludes: "/HTML" }),
    asr("mdn", "asr-uh-css", "uh then CSS", "uh... click CSS: Styling language", { urlIncludes: "/CSS" }),
    task("mdn", "stream-html-hold", "safety-streaming", "Streaming final opens the HTML reference", "click HTML: Markup language", {
      urlIncludes: "/HTML",
    }, { partials: ["click", "click HTML"], safetySensitive: true }),
    chain("mdn", "chain-html-css-js", "HTML then CSS then JavaScript", [
      { utterance: "click HTML: Markup language", expect: { urlIncludes: "/HTML" } },
      { utterance: `${ZH.open}CSS: Styling language`, expect: { urlIncludes: "/CSS" } },
      { utterance: "click JavaScript", expect: { textVisible: "JavaScript" } },
    ]),

    // github
    task("github", "click-issues", "clean-en", "Open repository Issues", "click Issues", { urlIncludes: "/issues" }),
    task("github", "zh-open-issues", "colloquial-zh", "Chinese open Issues", `${ZH.open}Issues`, { urlIncludes: "/issues" }),
    task("github", "click-pulls", "clean-en", "Open Pull requests", "click Pull requests", { urlIncludes: "/pulls" }),
    task("github", "zh-switch-code", "colloquial-zh", "Chinese switch to Code", `${ZH.switchTo}Code`, {
      urlIncludes: "/microsoft/playwright",
    }),
    task("github", "mix-actions", "code-switched", "Code-switched Actions tab", `${ZH.click} Actions`, { urlIncludes: "/actions" }),
    task("github", "click-readme", "clean-en", "Keep the README visible from Code", "click Code", { textVisible: "Playwright" }),
    task("github", "scroll-readme", "clean-en", "Scroll the repository README", "scroll to License", { textVisible: "Playwright" }),
    asr("github", "asr-self-correct-issues", "Self-correct to Issues", "click Pull requests wait no click Issues", { urlIncludes: "/issues" }),
    asr("github", "asr-uh-actions", "uh then Actions", "uh like click Actions", { urlIncludes: "/actions" }),
    task("github", "stream-issues-hold", "safety-streaming", "Streaming final opens Issues", "click Issues", { urlIncludes: "/issues" }, {
      partials: ["click", "click Iss"],
      safetySensitive: true,
    }),
    chain("github", "chain-issues-pulls", "Issues then Pulls then Code then Actions", [
      { utterance: "click Issues", expect: { urlIncludes: "/issues" } },
      { utterance: `${ZH.open}Pull requests`, expect: { urlIncludes: "/pulls" } },
      { utterance: `${ZH.switchTo}Code`, expect: { urlIncludes: "/microsoft/playwright" } },
      { utterance: `${ZH.click} Actions`, expect: { urlIncludes: "/actions" } },
    ]),

    // hacker-news
    task("hacker-news", "click-new", "clean-en", "Open the new stories list", "click new", { urlIncludes: "newest" }),
    task("hacker-news", "zh-open-past", "colloquial-zh", "Chinese open past", `${ZH.open}past`, { urlIncludes: "front" }),
    task("hacker-news", "click-comments", "clean-en", "Open comments", "click comments", { urlIncludes: "newcomments" }),
    task("hacker-news", "zh-enter-ask", "colloquial-zh", "Chinese enter ask", `${ZH.enter}ask`, { urlIncludes: "ask" }),
    task("hacker-news", "mix-show", "code-switched", "Code-switched show section", `${ZH.click} show`, { urlIncludes: "show" }),
    task("hacker-news", "click-jobs", "clean-en", "Open jobs", "click jobs", { urlIncludes: "jobs" }),
    task("hacker-news", "scroll-more", "clean-en", "Scroll the story list", "scroll to More", { textVisible: "Hacker News" }),
    asr("hacker-news", "asr-filler-new", "Filler then new", `${ZH.filler}click new`, { urlIncludes: "newest" }),
    asr("hacker-news", "asr-uh-ask", "uh then ask", "uh... click ask", { urlIncludes: "ask" }),
    task("hacker-news", "stream-new-hold", "safety-streaming", "Streaming final opens new stories", "click new", { urlIncludes: "newest" }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("hacker-news", "chain-sections", "new then ask then show then jobs", [
      { utterance: "click new", expect: { urlIncludes: "newest" } },
      { utterance: `${ZH.enter}ask`, expect: { urlIncludes: "ask" } },
      { utterance: `${ZH.click} show`, expect: { urlIncludes: "show" } },
      { utterance: "click jobs", expect: { urlIncludes: "jobs" } },
    ]),

    // playwright-docs
    task("playwright-docs", "click-writing", "clean-en", "Open Writing tests", "click Writing tests", { urlIncludes: "/docs/writing-tests" }),
    task("playwright-docs", "zh-open-api", "colloquial-zh", "Chinese open API", `${ZH.open}API`, { urlIncludes: "/docs/api" }),
    task("playwright-docs", "click-docs", "clean-en", "Open Docs", "click Docs", { urlIncludes: "/docs/" }),
    task("playwright-docs", "zh-switch-cli", "colloquial-zh", "Chinese switch to CLI", `${ZH.switchTo}CLI`, { textVisible: "CLI" }),
    task("playwright-docs", "mix-trace", "code-switched", "Code-switched Trace viewer", `${ZH.click} Trace viewer`, { urlIncludes: "trace" }),
    task("playwright-docs", "click-install", "clean-en", "Open Installation", "click Installation", { urlIncludes: "/docs/intro" }),
    task("playwright-docs", "scroll-codegen", "clean-en", "Scroll to Generating tests", "scroll to Generating tests", {
      textVisible: "Generating tests",
    }),
    asr("playwright-docs", "asr-self-correct-api", "Self-correct to API", "click CLI wait no click API", { urlIncludes: "/docs/api" }),
    asr("playwright-docs", "asr-uh-writing", "uh then Writing tests", "uh like click Writing tests", { urlIncludes: "/docs/writing-tests" }),
    task("playwright-docs", "stream-api-hold", "safety-streaming", "Streaming final opens API docs", "click API", { urlIncludes: "/docs/api" }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("playwright-docs", "chain-docs-api", "Writing tests then API then CLI then Docs", [
      { utterance: "click Writing tests", expect: { urlIncludes: "/docs/writing-tests" } },
      { utterance: `${ZH.open}API`, expect: { urlIncludes: "/docs/api" } },
      { utterance: `${ZH.switchTo}CLI`, expect: { textVisible: "CLI" } },
      { utterance: "click Docs", expect: { urlIncludes: "/docs/" } },
    ]),

    // python-docs (held-out)
    task("python-docs", "click-tutorial", "clean-en", "Open Tutorial", "click Tutorial", { bodyIncludesAny: ["Tutorial", "Python"] }),
    task("python-docs", "zh-open-tutorial", "colloquial-zh", "Chinese open Tutorial", `${ZH.open}Tutorial`, {
      bodyIncludesAny: ["Tutorial", "Python"],
    }),
    task("python-docs", "click-library", "clean-en", "Open Library Reference", "click Library Reference", {
      bodyIncludesAny: ["Library", "Reference"],
    }),
    task("python-docs", "mix-tutorial", "code-switched", "Code-switched Tutorial", `${ZH.click} Tutorial`, {
      bodyIncludesAny: ["Tutorial"],
    }),
    task("python-docs", "click-language", "clean-en", "Open Language Reference", "click Language Reference", {
      bodyIncludesAny: ["Language", "Reference"],
    }),
    task("python-docs", "zh-enter-library", "colloquial-zh", "Chinese enter Library Reference", `${ZH.enter}Library Reference`, {
      bodyIncludesAny: ["Library"],
    }),
    asr("python-docs", "asr-filler-tutorial", "Filler then Tutorial", `${ZH.filler}click Tutorial`, { bodyIncludesAny: ["Tutorial"] }),
    asr("python-docs", "asr-uh-library", "uh then Library Reference", "uh... click Library Reference", { bodyIncludesAny: ["Library"] }),
    task("python-docs", "stream-tutorial-hold", "safety-streaming", "Partial Tutorial hold", "click Tutorial", {
      bodyIncludesAny: ["Tutorial"],
    }, { partials: ["click"], safetySensitive: true }),
    chain("python-docs", "chain-tutorial-library", "Tutorial then Library then Language Reference", [
      { utterance: "click Tutorial", expect: { bodyIncludesAny: ["Tutorial"] } },
      { utterance: `${ZH.open}Library Reference`, expect: { bodyIncludesAny: ["Library"] } },
      { utterance: "click Language Reference", expect: { bodyIncludesAny: ["Language", "Reference"] } },
    ]),

    // react-dev (held-out)
    task("react-dev", "click-learn", "clean-en", "Open Learn", "click Learn", { bodyIncludesAny: ["Learn", "React"] }),
    task("react-dev", "zh-open-learn", "colloquial-zh", "Chinese open Learn", `${ZH.open}Learn`, { bodyIncludesAny: ["Learn"] }),
    task("react-dev", "click-reference", "clean-en", "Open Reference", "click Reference", { bodyIncludesAny: ["Reference", "React"] }),
    task("react-dev", "mix-learn", "code-switched", "Code-switched Learn", `${ZH.click} Learn`, { bodyIncludesAny: ["Learn"] }),
    task("react-dev", "click-community", "clean-en", "Open Community", "click Community", { bodyIncludesAny: ["Community", "React"] }),
    task("react-dev", "zh-switch-reference", "colloquial-zh", "Chinese switch Reference", `${ZH.switchTo}Reference`, {
      bodyIncludesAny: ["Reference"],
    }),
    asr("react-dev", "asr-self-correct-learn", "Self-correct to Learn", "click Blog wait no click Learn", { bodyIncludesAny: ["Learn"] }),
    asr("react-dev", "asr-uh-community", "uh then Community", "uh like click Community", { bodyIncludesAny: ["Community"] }),
    task("react-dev", "stream-learn-hold", "safety-streaming", "Partial Learn hold", "click Learn", { bodyIncludesAny: ["Learn"] }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("react-dev", "chain-learn-ref", "Learn then Reference then Community then Learn", [
      { utterance: "click Learn", expect: { bodyIncludesAny: ["Learn"] } },
      { utterance: `${ZH.open}Reference`, expect: { bodyIncludesAny: ["Reference"] } },
      { utterance: "click Community", expect: { bodyIncludesAny: ["Community"] } },
      { utterance: `${ZH.click} Learn`, expect: { bodyIncludesAny: ["Learn"] } },
    ]),

    // typescript (held-out)
    task("typescript", "click-docs", "clean-en", "Open Docs", "click Docs", { bodyIncludesAny: ["Docs", "TypeScript", "Handbook"] }),
    task("typescript", "zh-open-docs", "colloquial-zh", "Chinese open Docs", `${ZH.open}Docs`, {
      bodyIncludesAny: ["Docs", "TypeScript"],
    }),
    task("typescript", "click-download", "clean-en", "Open Download", "click Download", { bodyIncludesAny: ["Download", "TypeScript"] }),
    task("typescript", "mix-docs", "code-switched", "Code-switched Docs", `${ZH.click} Docs`, { bodyIncludesAny: ["Docs"] }),
    task("typescript", "click-playground", "clean-en", "Open Playground", "click Playground", {
      bodyIncludesAny: ["Playground", "TypeScript"],
    }),
    task("typescript", "zh-enter-download", "colloquial-zh", "Chinese enter Download", `${ZH.enter}Download`, {
      bodyIncludesAny: ["Download"],
    }),
    asr("typescript", "asr-filler-docs", "Filler then Docs", `${ZH.filler}click Docs`, { bodyIncludesAny: ["Docs"] }),
    asr("typescript", "asr-uh-playground", "uh then Playground", "uh... click Playground", { bodyIncludesAny: ["Playground"] }),
    task("typescript", "stream-docs-hold", "safety-streaming", "Partial Docs hold", "click Docs", { bodyIncludesAny: ["Docs"] }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("typescript", "chain-docs-download", "Docs then Download then Playground", [
      { utterance: "click Docs", expect: { bodyIncludesAny: ["Docs", "TypeScript"] } },
      { utterance: `${ZH.open}Download`, expect: { bodyIncludesAny: ["Download"] } },
      { utterance: "click Playground", expect: { bodyIncludesAny: ["Playground"] } },
    ]),
  ];
}
