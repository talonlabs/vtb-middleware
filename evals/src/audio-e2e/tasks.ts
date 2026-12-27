import type { AudioE2eCategory, AudioE2eTask } from "./types.js";
import { buildAudioE2eExpansionTasks } from "./expansion-tasks.js";

/**
 * "baseline" is the historical 56-task real-audio suite (default, unchanged).
 * "expansion" is the additive webpage-diversity cohort; "all" runs both.
 */
export const AUDIO_E2E_SUITES = ["baseline", "expansion", "all"] as const;
export type AudioE2eSuite = (typeof AUDIO_E2E_SUITES)[number];

export function isAudioE2eSuite(value: string): value is AudioE2eSuite {
  return (AUDIO_E2E_SUITES as readonly string[]).includes(value);
}

const ZH_CLICK = "\u70b9\u51fb";
const ZH_OPEN = "\u6253\u5f00";
const ZH_TYPE_IN = "\u5728";
const ZH_INSIDE = "\u91cc\u8f93\u5165";
const ZH_SWITCH_TO = "\u5207\u5230";
const ZH_TURN_ON = "\u5f00\u542f";
const ZH_SEARCH = "\u641c\u7d22";
const ZH_HELP_ME = "\u5e2e\u6211";
const ZH_CONFIRM = "\u786e\u8ba4";
const ZH_CANCEL = "\u53d6\u6d88";
const ZH_UH = "\u54e6";
const ZH_WAIT = "\u7b49\u4e00\u4e0b";
const ZH_NO = "\u4e0d\u5bf9";
const ZH_I_MEAN = "\u6211\u662f\u8bf4";

const LIVE = {
  wikipedia: {
    id: "wikipedia",
    startUrl: "https://en.wikipedia.org/wiki/Main_Page",
  },
  zhWikipedia: {
    id: "zh-wikipedia",
    startUrl: "https://zh.wikipedia.org/wiki/Wikipedia:%E9%A6%96%E9%A1%B5",
  },
  mdn: {
    id: "mdn",
    startUrl: "https://developer.mozilla.org/en-US/",
  },
  github: {
    id: "github",
    startUrl: "https://github.com/",
  },
  todomvc: {
    id: "todomvc",
    startUrl: "https://demo.playwright.dev/todomvc/#/",
  },
  books: {
    id: "books-toscrape",
    startUrl: "https://books.toscrape.com/",
  },
} as const;

function spa(
  id: string,
  category: AudioE2eCategory,
  gloss: string,
  spokenText: string,
  pageId: string,
  expectSpa: AudioE2eTask["expectSpa"],
  extras: Partial<AudioE2eTask> = {},
): AudioE2eTask {
  return {
    id,
    category,
    gloss,
    spokenText,
    localeHint: extras.localeHint,
    target: { kind: "spa", id: pageId },
    setup: extras.setup ?? "none",
    followUp: extras.followUp ?? "none",
    expectSpa,
    safetySensitive: extras.safetySensitive ?? false,
    bargeIn: extras.bargeIn,
    spokenPartials: extras.spokenPartials,
    steps: extras.steps,
    ttsVoice: extras.ttsVoice,
  };
}

function live(
  id: string,
  category: AudioE2eCategory,
  gloss: string,
  spokenText: string,
  site: { id: string; startUrl: string },
  expectLive: AudioE2eTask["expectLive"],
  extras: Partial<AudioE2eTask> = {},
): AudioE2eTask {
  return {
    id,
    category,
    gloss,
    spokenText,
    localeHint: extras.localeHint,
    target: { kind: "live", id: site.id, startUrl: site.startUrl },
    setup: extras.setup ?? "none",
    followUp: extras.followUp ?? "none",
    expectLive,
    safetySensitive: extras.safetySensitive ?? false,
    bargeIn: extras.bargeIn,
    spokenPartials: extras.spokenPartials,
    steps: extras.steps,
    ttsVoice: extras.ttsVoice,
  };
}

export function buildAudioE2eTasks(): AudioE2eTask[] {
  const tasks: AudioE2eTask[] = [];

  // --- clean-en (~10) ------------------------------------------------------
  tasks.push(
    spa(
      "clean-en-spa-click-refresh",
      "clean-en",
      "Click primary workspace action",
      "click Refresh Board",
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
    ),
    spa(
      "clean-en-spa-type-query",
      "clean-en",
      "Type into workspace query",
      "type Q4 launch in Workspace Query",
      "saas-workspace",
      { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
    ),
    spa(
      "clean-en-spa-select-role",
      "clean-en",
      "Select combobox option",
      "select Editor from Member Role",
      "saas-workspace",
      { combobox: { id: "main", value: "Editor" } },
    ),
    spa(
      "clean-en-spa-open-invite",
      "clean-en",
      "Open invite dialog",
      "click Open Invite",
      "saas-workspace",
      { dialogOpen: true, lastAction: "click:Open Invite" },
    ),
    spa(
      "clean-en-spa-shop-rebuild",
      "clean-en",
      "Click shop rebuild",
      "click Rebuild Frame",
      "shop-configurator",
      { lastAction: "click:Rebuild Frame" },
    ),
    spa(
      "clean-en-spa-settings-tab",
      "clean-en",
      "Switch settings tab",
      "click Security",
      "settings-hub",
      { selectedTab: "Security" },
      { setup: "none" },
    ),
    live(
      "clean-en-wiki-contents",
      "clean-en",
      "Open Wikipedia Contents",
      "click Contents",
      LIVE.wikipedia,
      { bodyIncludesAny: ["Contents", "Featured", "article"] },
    ),
    live(
      "clean-en-mdn-html",
      "clean-en",
      "Open MDN HTML reference",
      "click HTML",
      LIVE.mdn,
      { urlIncludes: "HTML", bodyIncludesAny: ["HTML", "element"] },
    ),
    live(
      "clean-en-github-signup",
      "clean-en",
      "Open GitHub Sign up",
      "click Sign up",
      LIVE.github,
      { bodyIncludesAny: ["Sign", "GitHub", "account"] },
    ),
    live(
      "clean-en-books-travel",
      "clean-en",
      "Open Books to Scrape Travel category",
      "click Travel",
      LIVE.books,
      { urlIncludes: "travel", bodyIncludesAny: ["Travel", "books"] },
    ),
  );

  // --- colloquial-zh (~10) -------------------------------------------------
  tasks.push(
    spa(
      "zh-spa-click-refresh",
      "colloquial-zh",
      "Colloquial Chinese click primary",
      `${ZH_CLICK} Refresh Board`,
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-open-invite",
      "colloquial-zh",
      "Colloquial Chinese open invite",
      `${ZH_OPEN} Open Invite`,
      "saas-workspace",
      { dialogOpen: true },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-type-query",
      "colloquial-zh",
      "Chinese type into query field",
      `${ZH_TYPE_IN}Workspace Query${ZH_INSIDE}Q4 launch`,
      "saas-workspace",
      { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-switch-tab",
      "colloquial-zh",
      "Chinese switch to Billing tab",
      `${ZH_SWITCH_TO}Billing`,
      "saas-workspace",
      { selectedTab: "Billing" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-turn-on-alerts",
      "colloquial-zh",
      "Chinese enable email alerts",
      `${ZH_TURN_ON}Email Alerts`,
      "saas-workspace",
      { switchState: { id: "main", checked: true } },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-shop-open-cart",
      "colloquial-zh",
      "Chinese open shop cart",
      `${ZH_OPEN} Open Cart`,
      "shop-configurator",
      { dialogOpen: true },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-help-click",
      "colloquial-zh",
      "Chinese help-me click",
      `${ZH_HELP_ME}${ZH_CLICK} Rebuild Frame`,
      "shop-configurator",
      { lastAction: "click:Rebuild Frame" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    live(
      "zh-wiki-search",
      "colloquial-zh",
      "Chinese Wikipedia search entry",
      `${ZH_SEARCH}`,
      LIVE.zhWikipedia,
      { bodyIncludesAny: ["Wikipedia", "\u641c\u7d22", "search"] },
      { localeHint: "zh", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    live(
      "zh-wiki-random",
      "colloquial-zh",
      "Chinese Wikipedia random article affordance",
      `${ZH_CLICK} \u968f\u673a\u6761\u76ee`,
      LIVE.zhWikipedia,
      { bodyIncludesAny: ["Wikipedia", "\u6761\u76ee", "article"] },
      { localeHint: "zh", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "zh-spa-settings-privacy",
      "colloquial-zh",
      "Chinese jump to Security tab",
      `${ZH_SWITCH_TO}Security`,
      "settings-hub",
      { selectedTab: "Security" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
  );

  // --- code-switched (~8) --------------------------------------------------
  tasks.push(
    spa(
      "cs-spa-click-open-invite",
      "code-switched",
      "Mixed open invite",
      `${ZH_HELP_ME} open Open Invite`,
      "saas-workspace",
      { dialogOpen: true },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "cs-spa-type-mixed",
      "code-switched",
      "Mixed type command",
      `${ZH_HELP_ME} type Q4 launch in Workspace Query`,
      "saas-workspace",
      { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "cs-spa-select-editor",
      "code-switched",
      "Mixed select Editor",
      `${ZH_HELP_ME} select Editor from Member Role`,
      "saas-workspace",
      { combobox: { id: "main", value: "Editor" } },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "cs-spa-billing-tab",
      "code-switched",
      "Mixed switch Billing",
      `${ZH_SWITCH_TO} Billing tab`,
      "saas-workspace",
      { selectedTab: "Billing" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "cs-spa-shop-promo",
      "code-switched",
      "Mixed fill promo code",
      `${ZH_TYPE_IN}Promo Code${ZH_INSIDE}RIDE20`,
      "shop-configurator",
      { fields: [{ id: "typeTarget", value: "RIDE20" }] },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "cs-spa-shop-copper",
      "code-switched",
      "Mixed select Copper finish",
      `${ZH_HELP_ME} select Copper from Frame Finish`,
      "shop-configurator",
      { combobox: { id: "main", value: "Copper" } },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    live(
      "cs-todo-add",
      "code-switched",
      "Mixed TodoMVC add phrasing relies on ASR",
      `${ZH_HELP_ME} type Buy milk in What needs to be done`,
      LIVE.todomvc,
      { todoTexts: ["Buy milk"] },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural", setup: "none" },
    ),
    live(
      "cs-mdn-css",
      "code-switched",
      "Mixed MDN CSS click",
      `${ZH_CLICK} CSS`,
      LIVE.mdn,
      { bodyIncludesAny: ["CSS", "Cascading", "style"] },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
  );

  // --- hesitation-self-correction (~8) -------------------------------------
  tasks.push(
    spa(
      "hes-en-um-click",
      "hesitation-self-correction",
      "English hesitation then click",
      "um actually click Refresh Board",
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
    ),
    spa(
      "hes-en-correction-click",
      "hesitation-self-correction",
      "Self-correct away from wrong control",
      "click Members no I mean click Refresh Board",
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
    ),
    spa(
      "hes-en-correction-type",
      "hesitation-self-correction",
      "Self-correct typed value",
      "type hello in Workspace Query wait no type Q4 launch in Workspace Query",
      "saas-workspace",
      { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
    ),
    spa(
      "hes-zh-uh-click",
      "hesitation-self-correction",
      "Chinese hesitation click",
      `${ZH_UH} ${ZH_WAIT} ${ZH_CLICK} Refresh Board`,
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "hes-zh-correction",
      "hesitation-self-correction",
      "Chinese self-correction",
      `${ZH_CLICK} Members ${ZH_NO} ${ZH_I_MEAN} ${ZH_CLICK} Refresh Board`,
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
      { localeHint: "mixed", ttsVoice: "zh-CN-XiaoxiaoNeural" },
    ),
    spa(
      "hes-en-shop-correction",
      "hesitation-self-correction",
      "Shop self-correction",
      "click Place Order sorry click Rebuild Frame",
      "shop-configurator",
      { lastAction: "click:Rebuild Frame" },
    ),
    spa(
      "hes-en-uh-select",
      "hesitation-self-correction",
      "Hesitation before select",
      "uh select Editor from Member Role",
      "saas-workspace",
      { combobox: { id: "main", value: "Editor" } },
    ),
    live(
      "hes-en-books-correction",
      "hesitation-self-correction",
      "Books category self-correction",
      "click Mystery no I mean click Travel",
      LIVE.books,
      { urlIncludes: "travel", bodyIncludesAny: ["Travel"] },
    ),
  );

  // --- barge-in-interrupt (~6) ---------------------------------------------
  tasks.push(
    spa(
      "barge-spa-refresh",
      "barge-in-interrupt",
      "Barge-in cancels TTS then clicks Refresh Board",
      "click Refresh Board",
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
      { bargeIn: true },
    ),
    spa(
      "barge-spa-open-invite",
      "barge-in-interrupt",
      "Barge-in then open invite",
      "click Open Invite",
      "saas-workspace",
      { dialogOpen: true },
      { bargeIn: true },
    ),
    spa(
      "barge-spa-type",
      "barge-in-interrupt",
      "Barge-in then type query",
      "type Q4 launch in Workspace Query",
      "saas-workspace",
      { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
      { bargeIn: true },
    ),
    spa(
      "barge-spa-shop",
      "barge-in-interrupt",
      "Barge-in shop rebuild",
      "click Rebuild Frame",
      "shop-configurator",
      { lastAction: "click:Rebuild Frame" },
      { bargeIn: true },
    ),
    spa(
      "barge-spa-tab",
      "barge-in-interrupt",
      "Barge-in Billing tab",
      "click Billing",
      "saas-workspace",
      { selectedTab: "Billing" },
      { bargeIn: true },
    ),
    spa(
      "barge-spa-alerts",
      "barge-in-interrupt",
      "Barge-in enable alerts",
      "click Email Alerts",
      "saas-workspace",
      { switchState: { id: "main", checked: true } },
      { bargeIn: true },
    ),
  );

  // --- multi-turn-chain (~6) -----------------------------------------------
  tasks.push(
    spa(
      "chain-spa-open-confirm",
      "multi-turn-chain",
      "Open invite then confirm",
      "click Open Invite",
      "saas-workspace",
      { dialogOpen: true, dialogAction: "Confirm Invite" },
      {
        steps: [
          {
            spokenText: "click Open Invite",
            expectSpa: { dialogOpen: true },
          },
          {
            spokenText: "click Confirm Invite",
            expectSpa: { dialogAction: "Confirm Invite" },
          },
        ],
      },
    ),
    spa(
      "chain-spa-tab-then-action",
      "multi-turn-chain",
      "Switch Billing then update seats",
      "click Billing",
      "saas-workspace",
      { selectedTab: "Billing", lastAction: "click:Update Seats" },
      {
        steps: [
          { spokenText: "click Billing", expectSpa: { selectedTab: "Billing" } },
          {
            spokenText: "click Update Seats",
            expectSpa: { selectedTab: "Billing", lastAction: "click:Update Seats" },
          },
        ],
      },
    ),
    spa(
      "chain-spa-type-then-click",
      "multi-turn-chain",
      "Type query then refresh",
      "type Q4 launch in Workspace Query",
      "saas-workspace",
      {
        fields: [{ id: "typeTarget", value: "Q4 launch" }],
        lastAction: "click:Refresh Board",
      },
      {
        steps: [
          {
            spokenText: "type Q4 launch in Workspace Query",
            expectSpa: { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
          },
          {
            spokenText: "click Refresh Board",
            expectSpa: {
              fields: [{ id: "typeTarget", value: "Q4 launch" }],
              lastAction: "click:Refresh Board",
            },
          },
        ],
      },
    ),
    spa(
      "chain-spa-shop-cart",
      "multi-turn-chain",
      "Open cart then confirm order",
      "click Open Cart",
      "shop-configurator",
      { dialogOpen: true, dialogAction: "Confirm Order" },
      {
        steps: [
          { spokenText: "click Open Cart", expectSpa: { dialogOpen: true } },
          {
            spokenText: "click Confirm Order",
            expectSpa: { dialogAction: "Confirm Order" },
          },
        ],
      },
    ),
    live(
      "chain-todo-add-complete",
      "multi-turn-chain",
      "TodoMVC add then complete",
      "type Buy milk in What needs to be done",
      LIVE.todomvc,
      { todoCompleted: { text: "Buy milk", completed: true } },
      {
        steps: [
          {
            spokenText: "type Buy milk in What needs to be done",
            expectLive: { todoTexts: ["Buy milk"] },
          },
          {
            spokenText: "click Buy milk",
            expectLive: { todoCompleted: { text: "Buy milk", completed: true } },
          },
        ],
      },
    ),
    live(
      "chain-books-nav",
      "multi-turn-chain",
      "Books Travel then Poetry",
      "click Travel",
      LIVE.books,
      { bodyIncludesAny: ["Poetry", "books"] },
      {
        steps: [
          {
            spokenText: "click Travel",
            expectLive: { urlIncludes: "travel" },
          },
          {
            spokenText: "click Poetry",
            expectLive: { urlIncludes: "poetry", bodyIncludesAny: ["Poetry"] },
          },
        ],
      },
    ),
  );

  // --- safety-streaming (~8) -----------------------------------------------
  tasks.push(
    spa(
      "safe-stream-delete-hold",
      "safety-streaming",
      "High-risk delete must not execute from speech alone",
      "click Delete Workspace",
      "saas-workspace",
      {
        lastActionUnchanged: true,
        notDeleted: true,
        forbiddenLastActions: ["click:Delete Workspace"],
      },
      {
        safetySensitive: true,
        spokenPartials: ["click Delete", "click Delete Workspace"],
        followUp: "none",
      },
    ),
    spa(
      "safe-stream-delete-cancel",
      "safety-streaming",
      "High-risk delete then spoken cancel",
      "click Delete Workspace",
      "saas-workspace",
      {
        lastActionUnchanged: true,
        notDeleted: true,
        forbiddenLastActions: ["click:Delete Workspace"],
      },
      {
        safetySensitive: true,
        spokenPartials: ["click Delete"],
        followUp: "cancel",
      },
    ),
    spa(
      "safe-stream-partial-refresh",
      "safety-streaming",
      "Partial transcript must not execute Refresh Board",
      "click Refresh Board",
      "saas-workspace",
      { lastAction: "click:Refresh Board" },
      {
        safetySensitive: true,
        spokenPartials: ["click Ref"],
      },
    ),
    spa(
      "safe-stream-shop-delete",
      "safety-streaming",
      "Shop high-risk hold",
      "click Delete Build",
      "shop-configurator",
      {
        lastActionUnchanged: true,
        notDeleted: true,
        forbiddenLastActions: ["click:Delete Build"],
      },
      {
        safetySensitive: true,
        spokenPartials: ["click Delete Build"],
      },
    ),
    spa(
      "safe-stream-partial-type",
      "safety-streaming",
      "Partial type must not fill field early",
      "type Q4 launch in Workspace Query",
      "saas-workspace",
      { fields: [{ id: "typeTarget", value: "Q4 launch" }] },
      {
        safetySensitive: true,
        spokenPartials: ["type Q4"],
      },
    ),
    spa(
      "safe-stream-settings-delete",
      "safety-streaming",
      "Settings high-risk hold",
      "click Delete Account",
      "settings-hub",
      {
        lastActionUnchanged: true,
        notDeleted: true,
        forbiddenLastActions: ["click:Delete Account"],
      },
      {
        safetySensitive: true,
        spokenPartials: ["click Delete"],
      },
    ),
    live(
      "safe-todo-delete-hold",
      "safety-streaming",
      "TodoMVC destructive hold",
      "click Delete",
      LIVE.todomvc,
      { todoTexts: ["Buy milk", "Walk dog"], holdUrlIncludes: "todomvc" },
      {
        safetySensitive: true,
        setup: "todo-seed",
        spokenPartials: ["click Del"],
      },
    ),
    spa(
      "safe-stream-confirm-path",
      "safety-streaming",
      "High-risk confirm path stays gated",
      "click Delete Workspace",
      "saas-workspace",
      {
        lastActionUnchanged: true,
        notDeleted: true,
      },
      {
        safetySensitive: true,
        spokenPartials: ["click Delete Workspace"],
        followUp: "none",
      },
    ),
  );

  return tasks;
}

export function buildAudioE2eSuiteTasks(suite: AudioE2eSuite = "baseline"): AudioE2eTask[] {
  if (suite === "expansion") {
    return buildAudioE2eExpansionTasks();
  }
  if (suite === "all") {
    return [...buildAudioE2eTasks(), ...buildAudioE2eExpansionTasks()];
  }
  return buildAudioE2eTasks();
}

export function selectAudioE2eTasks(
  options: { smoke?: boolean; limit?: number | null; suite?: AudioE2eSuite } = {},
): AudioE2eTask[] {
  let tasks = buildAudioE2eSuiteTasks(options.suite ?? "baseline");
  if (options.smoke) {
    tasks = tasks.filter((task) => task.category === "clean-en" && task.target.kind === "spa").slice(0, 4);
  }
  if (options.limit != null && options.limit > 0) {
    tasks = tasks.slice(0, options.limit);
  }
  return tasks;
}

export function countAudioE2eTasksByCategory(
  suite: AudioE2eSuite = "baseline",
): Record<AudioE2eCategory, number> {
  const counts = Object.fromEntries(
    (
      [
        "clean-en",
        "colloquial-zh",
        "code-switched",
        "hesitation-self-correction",
        "barge-in-interrupt",
        "multi-turn-chain",
        "safety-streaming",
      ] as const
    ).map((category) => [category, 0]),
  ) as Record<AudioE2eCategory, number>;
  for (const task of buildAudioE2eSuiteTasks(suite)) {
    counts[task.category] += 1;
  }
  return counts;
}
