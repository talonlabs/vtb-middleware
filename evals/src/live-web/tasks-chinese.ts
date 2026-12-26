import { asr, chain, task } from "./task-helpers.js";
import type { LiveWebTask } from "./types.js";
import { ZH } from "./zh.js";

export function buildChineseWebTasks(): LiveWebTask[] {
  return [
    // zh-wikipedia
    task("zh-wikipedia", "click-home", "clean-en", "Click the Chinese home label", `click ${ZH.home}`, {
      textVisible: "Wikipedia",
      bodyIncludesAny: [ZH.home, "Wikipedia"],
    }),
    task("zh-wikipedia", "zh-open-home", "colloquial-zh", "Chinese open home", `${ZH.open}${ZH.home}`, {
      bodyIncludesAny: [ZH.home, "Wikipedia"],
    }),
    task("zh-wikipedia", "mix-home", "code-switched", "Code-switched home click", `${ZH.click} ${ZH.home}`, {
      bodyIncludesAny: [ZH.home],
    }),
    task("zh-wikipedia", "search-type", "clean-en", "Type into Wikipedia search", "type Turing in Search", {
      inputValue: { selector: "#searchInput", value: "Turing" },
    }),
    task("zh-wikipedia", "zh-search", "colloquial-zh", "Chinese search Ada", `${ZH.search}Ada`, {
      inputValue: { selector: "#searchInput", value: "Ada" },
    }),
    asr("zh-wikipedia", "asr-filler-home", "Filler before opening home", `${ZH.filler}${ZH.open}${ZH.home}`, {
      bodyIncludesAny: [ZH.home],
    }),
    asr("zh-wikipedia", "asr-self-correct-search", "Self-correction into search", `${ZH.search}Alan ${ZH.waitNo}${ZH.selfCorrect} Ada`, {
      inputValue: { selector: "#searchInput", value: "Ada" },
    }),
    task("zh-wikipedia", "stream-search-hold", "safety-streaming", "Partial search must not navigate away", "type Turing in Search", {
      inputValue: { selector: "#searchInput", value: "Turing" },
    }, { partials: ["type", "type Tur"], safetySensitive: true }),
    chain("zh-wikipedia", "chain-search-home", "Search then return via home", [
      { utterance: "type Grace Hopper in Search", expect: { inputValue: { selector: "#searchInput", value: "Grace Hopper" } } },
      { utterance: `click ${ZH.home}`, expect: { bodyIncludesAny: [ZH.home] } },
      { utterance: `${ZH.search}Ada Lovelace`, expect: { inputValue: { selector: "#searchInput", value: "Ada Lovelace" } } },
    ]),

    // mdn-zh
    task("mdn-zh", "click-html", "clean-en", "Open HTML card on Chinese MDN", "click HTML", { urlIncludes: "/HTML", bodyIncludesAny: ["HTML"] }),
    task("mdn-zh", "zh-open-css", "colloquial-zh", "Chinese open CSS", `${ZH.open}CSS`, { urlIncludes: "/CSS" }),
    task("mdn-zh", "zh-enter-js", "colloquial-zh", "Chinese enter JavaScript", `${ZH.enter}JavaScript`, { bodyIncludesAny: ["JavaScript"] }),
    task("mdn-zh", "mix-html", "code-switched", "Code-switched HTML", `${ZH.click} HTML`, { urlIncludes: "/HTML" }),
    task("mdn-zh", "click-learn", "clean-en", "Open Learn if present", "click Learn", { bodyIncludesAny: ["Learn", "MDN"] }),
    asr("mdn-zh", "asr-uh-css", "English filler then CSS", "uh like... click CSS", { urlIncludes: "/CSS" }),
    asr("mdn-zh", "asr-zh-filler-html", "Chinese filler then HTML", `${ZH.filler}${ZH.open}HTML`, { urlIncludes: "/HTML" }),
    task("mdn-zh", "stream-html-hold", "safety-streaming", "Streaming final opens HTML", "click HTML", { urlIncludes: "/HTML" }, {
      partials: ["click", "click HT"],
      safetySensitive: true,
    }),
    chain("mdn-zh", "chain-html-css", "HTML then CSS navigation chain", [
      { utterance: "click HTML", expect: { urlIncludes: "/HTML" } },
      { utterance: `${ZH.open}CSS`, expect: { urlIncludes: "/CSS" } },
      { utterance: `${ZH.click} JavaScript`, expect: { bodyIncludesAny: ["JavaScript"] } },
    ]),

    // runoob
    task("runoob", "click-python", "clean-en", "Open Python tutorials", "click Python", { bodyIncludesAny: ["Python"] }),
    task("runoob", "zh-open-python", "colloquial-zh", "Chinese open Python", `${ZH.open}Python`, { bodyIncludesAny: ["Python"] }),
    task("runoob", "click-html", "clean-en", "Open HTML on Runoob", "click HTML", { bodyIncludesAny: ["HTML"] }),
    task("runoob", "mix-css", "code-switched", "Code-switched CSS", `${ZH.click} CSS`, { bodyIncludesAny: ["CSS"] }),
    task("runoob", "zh-enter-js", "colloquial-zh", "Chinese enter JavaScript", `${ZH.enter}JavaScript`, { bodyIncludesAny: ["JavaScript"] }),
    asr("runoob", "asr-homophone-search", "ASR-ish search phrasing", `${ZH.searchHomophone} Python`, { bodyIncludesAny: ["Python"] }),
    asr("runoob", "asr-stutter-html", "Stuttered HTML click", "c-click HTML", { bodyIncludesAny: ["HTML"] }),
    task("runoob", "stream-python-hold", "safety-streaming", "Partial Python click hold", "click Python", { bodyIncludesAny: ["Python"] }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("runoob", "chain-topics", "Browse Python then HTML then CSS", [
      { utterance: "click Python", expect: { bodyIncludesAny: ["Python"] } },
      { utterance: `${ZH.open}HTML`, expect: { bodyIncludesAny: ["HTML"] } },
      { utterance: `${ZH.click} CSS`, expect: { bodyIncludesAny: ["CSS"] } },
      { utterance: "click JavaScript", expect: { bodyIncludesAny: ["JavaScript"] } },
    ]),

    // vue-cn
    task("vue-cn", "click-docs", "clean-en", "Open Vue docs", `click ${ZH.docs}`, { urlIncludes: "/guide", bodyIncludesAny: [ZH.docs, "Vue"] }),
    task("vue-cn", "zh-open-docs", "colloquial-zh", "Chinese open docs", `${ZH.open}${ZH.docs}`, { bodyIncludesAny: [ZH.docs, "Vue"] }),
    task("vue-cn", "click-playground", "clean-en", "Open playground", `click ${ZH.playground}`, { bodyIncludesAny: [ZH.playground, "Vue"] }),
    task("vue-cn", "mix-docs", "code-switched", "Code-switched docs", `${ZH.click} ${ZH.docs}`, { bodyIncludesAny: [ZH.docs] }),
    task("vue-cn", "zh-enter-ecosystem", "colloquial-zh", "Chinese enter ecosystem", `${ZH.enter}\u751f\u6001\u7cfb\u7edf`, {
      bodyIncludesAny: ["\u751f\u6001", "Vue"],
    }),
    asr("vue-cn", "asr-filler-docs", "Filler then docs", `${ZH.filler}${ZH.open}${ZH.docs}`, { bodyIncludesAny: [ZH.docs] }),
    asr("vue-cn", "asr-en-zh-docs", "uh then Chinese docs", `uh... ${ZH.open}${ZH.docs}`, { bodyIncludesAny: [ZH.docs] }),
    task("vue-cn", "stream-docs-hold", "safety-streaming", "Partial docs open hold", `click ${ZH.docs}`, { bodyIncludesAny: [ZH.docs] }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("vue-cn", "chain-docs-play", "Docs then playground then docs again", [
      { utterance: `${ZH.open}${ZH.docs}`, expect: { bodyIncludesAny: [ZH.docs, "Vue"] } },
      { utterance: `click ${ZH.playground}`, expect: { bodyIncludesAny: [ZH.playground, "Vue"] } },
      { utterance: `${ZH.click} ${ZH.docs}`, expect: { bodyIncludesAny: [ZH.docs] } },
    ]),

    // react-zh (held-out)
    task("react-zh", "click-learn", "clean-en", "Open Learn on Chinese React", `click ${ZH.learn}`, { bodyIncludesAny: [ZH.learn, "React"] }),
    task("react-zh", "zh-open-learn", "colloquial-zh", "Chinese open learn", `${ZH.open}${ZH.learn}`, { bodyIncludesAny: [ZH.learn] }),
    task("react-zh", "click-reference", "clean-en", "Open reference", `click ${ZH.reference}`, { bodyIncludesAny: [ZH.reference, "React"] }),
    task("react-zh", "mix-learn", "code-switched", "Code-switched learn", `${ZH.click} ${ZH.learn}`, { bodyIncludesAny: [ZH.learn] }),
    task("react-zh", "zh-switch-community", "colloquial-zh", "Chinese switch community", `${ZH.switchTo}${ZH.community}`, {
      bodyIncludesAny: [ZH.community, "React"],
    }),
    asr("react-zh", "asr-self-correct-learn", "Self-correct to Learn", `${ZH.open}${ZH.reference} ${ZH.waitNo}${ZH.selfCorrect}${ZH.learn}`, {
      bodyIncludesAny: [ZH.learn],
    }),
    asr("react-zh", "asr-filler-reference", "Filler then reference", `${ZH.filler}${ZH.open}${ZH.reference}`, {
      bodyIncludesAny: [ZH.reference],
    }),
    task("react-zh", "stream-learn-hold", "safety-streaming", "Partial Learn hold", `click ${ZH.learn}`, { bodyIncludesAny: [ZH.learn] }, {
      partials: ["click"],
      safetySensitive: true,
    }),
    chain("react-zh", "chain-learn-ref", "Learn then reference then community", [
      { utterance: `${ZH.open}${ZH.learn}`, expect: { bodyIncludesAny: [ZH.learn] } },
      { utterance: `click ${ZH.reference}`, expect: { bodyIncludesAny: [ZH.reference] } },
      { utterance: `${ZH.switchTo}${ZH.community}`, expect: { bodyIncludesAny: [ZH.community] } },
    ]),

    // python-zh (held-out)
    task("python-zh", "click-tutorial", "clean-en", "Open Chinese tutorial", `click ${ZH.tutorial}`, { bodyIncludesAny: [ZH.tutorial, "Python"] }),
    task("python-zh", "zh-open-tutorial", "colloquial-zh", "Chinese open tutorial", `${ZH.open}${ZH.tutorial}`, {
      bodyIncludesAny: [ZH.tutorial],
    }),
    task("python-zh", "click-library", "clean-en", "Open library reference label", "click Library Reference", {
      bodyIncludesAny: ["Library", "\u5e93"],
    }),
    task("python-zh", "mix-tutorial", "code-switched", "Code-switched tutorial", `${ZH.click} ${ZH.tutorial}`, {
      bodyIncludesAny: [ZH.tutorial],
    }),
    task("python-zh", "zh-enter-index", "colloquial-zh", "Chinese enter index", `${ZH.enter}${ZH.index}`, {
      bodyIncludesAny: [ZH.index, "Python"],
    }),
    asr("python-zh", "asr-uh-tutorial", "uh then tutorial", `uh like ${ZH.open}${ZH.tutorial}`, { bodyIncludesAny: [ZH.tutorial] }),
    asr("python-zh", "asr-homophone-search", "ASR search variant", `${ZH.searchHomophone} Python`, { bodyIncludesAny: ["Python"] }),
    task("python-zh", "stream-tutorial-hold", "safety-streaming", "Partial tutorial hold", `click ${ZH.tutorial}`, {
      bodyIncludesAny: [ZH.tutorial],
    }, { partials: ["click"], safetySensitive: true }),
    chain("python-zh", "chain-tutorial-index", "Tutorial then index then module list", [
      { utterance: `${ZH.open}${ZH.tutorial}`, expect: { bodyIncludesAny: [ZH.tutorial] } },
      { utterance: `click ${ZH.index}`, expect: { bodyIncludesAny: [ZH.index, "Python"] } },
      { utterance: `${ZH.enter}${ZH.module}`, expect: { bodyIncludesAny: [ZH.module, "Python"] } },
    ]),
  ];
}
