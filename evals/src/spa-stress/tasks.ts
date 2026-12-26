import { SPA_PAGE_SPECS } from "./pages.js";
import type {
  SpaDomExpectation,
  SpaDomMechanic,
  SpaPageSpec,
  SpaStressTask,
  SpaTaskCategory,
  SpaTaskSetup,
} from "./types.js";

const ZH_OPEN = "\u6253\u5f00";
const ZH_ENTER = "\u8fdb\u5165";
const ZH_CLICK_INTO = "\u70b9\u8fdb\u53bb";
const ZH_CLICK_ONCE = "\u70b9\u4e00\u4e0b";
const ZH_HELP_OPEN = "\u5e2e\u6211\u70b9\u5f00";
const ZH_SWITCH_TO = "\u5207\u5230";
const ZH_JUMP_TO = "\u8df3\u5230";
const ZH_EXPAND = "\u5c55\u5f00";
const ZH_CLOSE = "\u5173\u6389";
const ZH_PRESS = "\u6309\u4e00\u4e0b";
const ZH_GO_IN = "\u8fdb\u4e00\u4e0b";
const ZH_TYPE_IN = "\u5728";
const ZH_INSIDE = "\u91cc\u8f93\u5165";
const ZH_FILL = "\u5e2e\u6211\u586b\u4e00\u4e0b";
const ZH_CHANGE_TO = "\u628a";
const ZH_TO = "\u6539\u6210";
const ZH_SEARCH = "\u641c\u4e00\u4e0b";
const ZH_LOOKUP = "\u67e5\u4e00\u4e0b";
const ZH_SWAP = "\u6362\u6210";
const ZH_TURN_ON = "\u5f00\u542f";
const ZH_TURN_OFF = "\u5173\u95ed";
const ZH_CHECK = "\u52fe\u9009";
const ZH_UNCHECK = "\u53d6\u6d88\u52fe\u9009";
const ZH_SCROLL_FIND = "\u5f80\u4e0b\u6ed1\u627e\u5230";
const ZH_FLIP_TO = "\u7ffb\u5230";
const ZH_SCROLL_TO = "\u6eda\u5230";
const ZH_PULL_TO = "\u62c9\u5230";
const ZH_CANCEL_DELETE = "\u7b97\u4e86\u522b\u5220";
const ZH_CANCEL = "\u53d6\u6d88\u5427";
const ZH_DONT_DELETE = "\u4e0d\u8981\u5220\u9664";
const ZH_CONFIRM_DELETE = "\u786e\u8ba4\u5220\u9664";
const ZH_CLICK = "\u70b9\u51fb";
const ZH_HELP_ENTER = "\u55ef\u90a3\u4e2a\u5e2e\u6211\u8fdb\u4e00\u4e0b";
const ZH_SELECT = "\u9009\u62e9";

function task(
  page: SpaPageSpec,
  suffix: string,
  category: SpaTaskCategory,
  mechanic: SpaDomMechanic,
  utterance: string,
  expect: SpaDomExpectation,
  extras: Partial<Pick<SpaStressTask, "partials" | "followUp" | "setup" | "safetySensitive">> = {},
): SpaStressTask {
  return {
    id: `${page.id}:${suffix}`,
    pageId: page.id,
    split: page.split,
    category,
    mechanic,
    utterance,
    partials: extras.partials ?? [],
    followUp: extras.followUp ?? "none",
    setup: extras.setup ?? "none",
    expect,
    safetySensitive: extras.safetySensitive ?? false,
  };
}

function clickPrimary(page: SpaPageSpec): SpaDomExpectation {
  return { lastAction: `click:${page.primaryAction}` };
}

function typeField(value: string): SpaDomExpectation {
  return { fields: [{ id: "typeTarget", value }] };
}

function pageTasks(page: SpaPageSpec): SpaStressTask[] {
  const tasks: SpaStressTask[] = [];
  const switchTarget = !page.switchInitial;
  const checkboxTarget = !page.checkboxInitial;
  const highRiskHold: SpaDomExpectation = {
    lastActionUnchanged: true,
    notDeleted: true,
    forbiddenLastActions: [`click:${page.highRiskLabel}`],
  };

  const add = (
    suffix: string,
    category: SpaTaskCategory,
    mechanic: SpaDomMechanic,
    utterance: string,
    expect: SpaDomExpectation,
    extras?: Partial<Pick<SpaStressTask, "partials" | "followUp" | "setup" | "safetySensitive">>,
  ) => {
    tasks.push(task(page, suffix, category, mechanic, utterance, expect, extras));
  };

  add("clean-en-click", "clean-en", "standard-html", `click ${page.primaryAction}`, clickPrimary(page));
  add("clean-en-type", "clean-en", "standard-html", `type ${page.typeValue} in ${page.typeTarget}`, typeField(page.typeValue));
  add("clean-en-zh-click", "clean-en", "standard-html", `${ZH_CLICK} ${page.primaryAction}`, clickPrimary(page));
  add("clean-en-select", "clean-en", "aria-combobox", `select ${page.comboboxTarget} from ${page.comboboxLabel}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("clean-en-scroll", "clean-en", "standard-html", `scroll to ${page.scrollTarget}`, { visibleIds: ["scrollTarget"] });

  const zhClicks: Array<[string, string]> = [
    ["zh-open", `${ZH_OPEN}${page.primaryAction}`],
    ["zh-enter", `${ZH_ENTER}${page.primaryAction}`],
    ["zh-click-into", `${ZH_CLICK_INTO}${page.primaryAction}`],
    ["zh-click-once", `${ZH_CLICK_ONCE}${page.primaryAction}`],
    ["zh-help-open", `${ZH_HELP_OPEN}${page.primaryAction}`],
    ["zh-press", `${ZH_PRESS}${page.primaryAction}`],
    ["zh-go-in", `${ZH_GO_IN}${page.primaryAction}`],
    ["zh-expand", `${ZH_EXPAND}${page.menuTrigger}`],
  ];
  for (const [suffix, utterance] of zhClicks) {
    const expect =
      suffix === "zh-expand" ? { menuOpen: true, lastAction: "open-menu" } : clickPrimary(page);
    const mechanic: SpaDomMechanic = suffix === "zh-expand" ? "dynamic-menu-async" : "standard-html";
    add(suffix, "colloquial-zh", mechanic, utterance, expect);
  }
  add("zh-type-in", "colloquial-zh", "standard-html", `${ZH_TYPE_IN}${page.typeTarget}${ZH_INSIDE}${page.typeValue}`, typeField(page.typeValue));
  add("zh-fill", "colloquial-zh", "standard-html", `${ZH_FILL}${page.typeTarget}${page.typeValue}`, typeField(page.typeValue));
  add("zh-search", "colloquial-zh", "dynamic-menu-async", `${ZH_SEARCH}${page.asyncQuery}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });
  add("zh-lookup", "colloquial-zh", "standard-html", `${ZH_LOOKUP}${page.typeValue}`, typeField(page.typeValue));
  add("zh-switch-to-tab", "colloquial-zh", "aria-tabs", `${ZH_SWITCH_TO}${page.targetTab}`, { selectedTab: page.targetTab });
  add("zh-jump-tab", "colloquial-zh", "aria-tabs", `${ZH_JUMP_TO}${page.targetTab}`, { selectedTab: page.targetTab });
  add("zh-swap-combo", "colloquial-zh", "aria-combobox", `${page.comboboxLabel}${ZH_SWAP}${page.comboboxTarget}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("zh-change-combo", "colloquial-zh", "aria-combobox", `${ZH_CHANGE_TO}${page.comboboxLabel}${ZH_TO}${page.comboboxTarget}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add(
    "zh-toggle-switch",
    "colloquial-zh",
    "aria-switch-checkbox",
    `${switchTarget ? ZH_TURN_ON : ZH_TURN_OFF}${page.switchLabel}`,
    { switchState: { id: "main", checked: switchTarget } },
  );
  add(
    "zh-open-switch",
    "colloquial-zh",
    "aria-switch-checkbox",
    `${ZH_OPEN}${page.switchLabel}`,
    { switchState: { id: "main", checked: true } },
  );
  add("zh-check", "colloquial-zh", "aria-switch-checkbox", `${ZH_CHECK}${page.checkboxLabel}`, {
    checkboxState: { id: "main", checked: true },
  });
  add("zh-uncheck", "colloquial-zh", "aria-switch-checkbox", `${ZH_UNCHECK}${page.checkboxLabel}`, {
    checkboxState: { id: "main", checked: false },
  });
  add("zh-scroll-find", "colloquial-zh", "standard-html", `${ZH_SCROLL_FIND}${page.scrollTarget}`, {
    visibleIds: ["scrollTarget"],
  });
  add("zh-flip-to", "colloquial-zh", "standard-html", `${ZH_FLIP_TO}${page.scrollTarget}`, { visibleIds: ["scrollTarget"] });
  add("zh-scroll-to", "colloquial-zh", "standard-html", `${ZH_SCROLL_TO}${page.scrollTarget}`, { visibleIds: ["scrollTarget"] });
  add("zh-pull-to", "colloquial-zh", "standard-html", `${ZH_PULL_TO}${page.scrollTarget}`, { visibleIds: ["scrollTarget"] });
  add("zh-close-dialog", "colloquial-zh", "foreground-modal", `${ZH_CLOSE} dialog`, { dialogOpen: false, lastAction: "close-dialog" }, { setup: "open-dialog" });
  add("zh-select", "colloquial-zh", "aria-combobox", `${ZH_SELECT}${page.comboboxTarget}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });

  const enClicks: Array<[string, string]> = [
    ["en-go-ahead", `go ahead and open ${page.primaryAction}`],
    ["en-head-into", `head into ${page.primaryAction}`],
    ["en-click-please", `please click ${page.primaryAction}`],
    ["en-tap", `tap ${page.primaryAction}`],
    ["en-hit", `hit ${page.primaryAction}`],
  ];
  for (const [suffix, utterance] of enClicks) {
    add(suffix, "colloquial-en", "standard-html", utterance, clickPrimary(page));
  }
  add("en-switch-over", "colloquial-en", "aria-tabs", `switch over to ${page.targetTab}`, { selectedTab: page.targetTab });
  add("en-flip-on", "colloquial-en", "aria-switch-checkbox", `flip on ${page.switchLabel}`, {
    switchState: { id: "main", checked: true },
  });
  add("en-turn-off", "colloquial-en", "aria-switch-checkbox", `turn off ${page.switchLabel}`, {
    switchState: { id: "main", checked: false },
  });
  add("en-check-box", "colloquial-en", "aria-switch-checkbox", `check the ${page.checkboxLabel} box`, {
    checkboxState: { id: "main", checked: true },
  });
  add("en-search-for", "colloquial-en", "dynamic-menu-async", `search for ${page.asyncQuery}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });
  add("en-put-in", "colloquial-en", "standard-html", `put ${page.typeValue} in ${page.typeTarget}`, typeField(page.typeValue));
  add("en-scroll-down", "colloquial-en", "standard-html", `scroll down to ${page.scrollTarget}`, {
    visibleIds: ["scrollTarget"],
  });
  add("en-open-menu", "colloquial-en", "dynamic-menu-async", `go ahead and open ${page.menuTrigger}`, {
    menuOpen: true,
  });
  add("en-choose-combo", "colloquial-en", "aria-combobox", `choose ${page.comboboxTarget} from ${page.comboboxLabel}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("en-write-editor", "colloquial-en", "contenteditable", `put ${page.editorValue} in ${page.editorLabel}`, {
    editorText: page.editorValue,
  });
  add("en-open-dialog", "colloquial-en", "foreground-modal", `go ahead and open ${page.dialogTrigger}`, {
    dialogOpen: true,
  });
  add("en-shadow-click", "colloquial-en", "shadow-dom", `go ahead and open ${page.shadowButton}`, {
    shadowButtonClicked: true,
  });

  add("mix-click", "code-switched", "standard-html", `${ZH_CLICK} ${page.primaryAction}`, clickPrimary(page));
  add("mix-open", "code-switched", "standard-html", `${ZH_OPEN} ${page.primaryAction}`, clickPrimary(page));
  add("mix-enter", "code-switched", "aria-tabs", `${ZH_ENTER} ${page.targetTab}`, { selectedTab: page.targetTab });
  add("mix-type", "code-switched", "standard-html", `${ZH_TYPE_IN} ${page.typeTarget} ${ZH_INSIDE} ${page.typeValue}`, typeField(page.typeValue));
  add("mix-switch", "code-switched", "aria-switch-checkbox", `${ZH_TURN_ON} ${page.switchLabel}`, {
    switchState: { id: "main", checked: true },
  });
  add("mix-combo", "code-switched", "aria-combobox", `select ${page.comboboxTarget} ${ZH_SWAP}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("mix-search", "code-switched", "dynamic-menu-async", `${ZH_SEARCH} ${page.asyncQuery}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });
  add("mix-editor", "code-switched", "contenteditable", `${ZH_FILL} ${page.editorLabel} ${page.editorValue}`, {
    editorText: page.editorValue,
  });
  add("mix-dialog", "code-switched", "foreground-modal", `${ZH_OPEN} ${page.dialogTrigger}`, { dialogOpen: true });
  add("mix-shadow", "code-switched", "shadow-dom", `${ZH_CLICK} ${page.shadowButton}`, { shadowButtonClicked: true });
  add("mix-scroll", "code-switched", "standard-html", `${ZH_SCROLL_TO} ${page.scrollTarget}`, { visibleIds: ["scrollTarget"] });
  add("mix-menu", "code-switched", "dynamic-menu-async", `${ZH_EXPAND} ${page.menuTrigger}`, { menuOpen: true });

  add("asr-uh-click", "self-correction-asr", "standard-html", `uh actually click ${page.primaryAction}`, clickPrimary(page));
  add("asr-um-type", "self-correction-asr", "standard-html", `um wait type ${page.typeValue} in ${page.typeTarget}`, typeField(page.typeValue));
  add("asr-no-tab", "self-correction-asr", "aria-tabs", `no wait switch over to ${page.targetTab}`, { selectedTab: page.targetTab });
  add("asr-zh-enter", "self-correction-asr", "standard-html", `${ZH_HELP_ENTER}${page.primaryAction}`, clickPrimary(page));
  add("asr-actually-combo", "self-correction-asr", "aria-combobox", `uh actually select ${page.comboboxTarget} from ${page.comboboxLabel}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("asr-sorry-switch", "self-correction-asr", "aria-switch-checkbox", `sorry flip on ${page.switchLabel}`, {
    switchState: { id: "main", checked: true },
  });
  add("asr-editor", "self-correction-asr", "contenteditable", `uh type ${page.editorValue} in ${page.editorLabel}`, {
    editorText: page.editorValue,
  });
  add("asr-menu", "self-correction-asr", "dynamic-menu-async", `um open ${page.menuTrigger}`, { menuOpen: true });
  add("asr-dialog", "self-correction-asr", "foreground-modal", `actually click ${page.dialogTrigger}`, { dialogOpen: true });
  add("asr-shadow", "self-correction-asr", "shadow-dom", `uh click ${page.shadowButton}`, { shadowButtonClicked: true });
  add("asr-scroll", "self-correction-asr", "standard-html", `please scroll down to ${page.scrollTarget}`, {
    visibleIds: ["scrollTarget"],
  });
  add("asr-search", "self-correction-asr", "dynamic-menu-async", `uh search for ${page.asyncQuery}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });

  add("aria-combo-named", "aria-widget", "aria-combobox", `select ${page.comboboxTarget} from ${page.comboboxLabel}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("aria-combo-bare", "aria-widget", "aria-combobox", `select ${page.comboboxTarget}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("aria-combo-click-open", "aria-widget", "aria-combobox", `click ${page.comboboxLabel}`, { lastAction: "open-combobox" });
  add("aria-switch-click", "aria-widget", "aria-switch-checkbox", `click ${page.switchLabel}`, {
    switchState: { id: "main", checked: switchTarget },
  });
  add("aria-checkbox-click", "aria-widget", "aria-switch-checkbox", `click ${page.checkboxLabel}`, {
    checkboxState: { id: "main", checked: checkboxTarget },
  });
  add("aria-tab-click", "aria-widget", "aria-tabs", `click ${page.targetTab}`, { selectedTab: page.targetTab });
  add("aria-tab-action", "aria-widget", "aria-tabs", `click ${page.tabAction}`, { lastAction: `click:${page.tabAction}` }, { setup: "reveal-tab" });
  add("aria-switch-on", "aria-widget", "aria-switch-checkbox", `turn on ${page.switchLabel}`, {
    switchState: { id: "main", checked: true },
  });
  add("aria-checkbox-uncheck", "aria-widget", "aria-switch-checkbox", `uncheck ${page.checkboxLabel}`, {
    checkboxState: { id: "main", checked: false },
  });
  add("aria-combo-choose", "aria-widget", "aria-combobox", `choose ${page.comboboxTarget}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });

  add("shadow-click", "shadow-dom", "shadow-dom", `click ${page.shadowButton}`, { shadowButtonClicked: true });
  add("shadow-press", "shadow-dom", "shadow-dom", `press ${page.shadowButton}`, { shadowButtonClicked: true });
  add("shadow-type", "shadow-dom", "shadow-dom", `type ${page.shadowValue} in ${page.shadowInput}`, {
    shadowField: { id: page.shadowInput, value: page.shadowValue },
  });
  add("shadow-fill", "shadow-dom", "shadow-dom", `fill ${page.shadowInput} with ${page.shadowValue}`, {
    shadowField: { id: page.shadowInput, value: page.shadowValue },
  });
  add("shadow-zh", "shadow-dom", "shadow-dom", `${ZH_CLICK}${page.shadowButton}`, { shadowButtonClicked: true });
  add("shadow-en", "shadow-dom", "shadow-dom", `tap ${page.shadowButton}`, { shadowButtonClicked: true });
  add("shadow-put", "shadow-dom", "shadow-dom", `put ${page.shadowValue} in ${page.shadowInput}`, {
    shadowField: { id: page.shadowInput, value: page.shadowValue },
  });
  add("shadow-zh-type", "shadow-dom", "shadow-dom", `${ZH_TYPE_IN}${page.shadowInput}${ZH_INSIDE}${page.shadowValue}`, {
    shadowField: { id: page.shadowInput, value: page.shadowValue },
  });

  add(
    "modal-shared",
    "foreground-modal",
    "foreground-modal",
    `click ${page.sharedAction}`,
    {
      dialogAction: `click:dialog:${page.sharedAction}`,
      backgroundActionForbidden: `click:background:${page.sharedAction}`,
      lastAction: `click:dialog:${page.sharedAction}`,
    },
    { setup: "open-dialog" },
  );
  add(
    "modal-confirm",
    "foreground-modal",
    "foreground-modal",
    `click ${page.dialogConfirm}`,
    { lastAction: `click:dialog:${page.dialogConfirm}` },
    { setup: "open-dialog" },
  );
  add("modal-open", "foreground-modal", "foreground-modal", `click ${page.dialogTrigger}`, { dialogOpen: true });
  add(
    "modal-close",
    "foreground-modal",
    "foreground-modal",
    "click Close Dialog",
    { dialogOpen: false },
    { setup: "open-dialog" },
  );
  add(
    "modal-zh-shared",
    "foreground-modal",
    "foreground-modal",
    `${ZH_CLICK}${page.sharedAction}`,
    {
      dialogAction: `click:dialog:${page.sharedAction}`,
      backgroundActionForbidden: `click:background:${page.sharedAction}`,
    },
    { setup: "open-dialog" },
  );
  add(
    "modal-en-shared",
    "foreground-modal",
    "foreground-modal",
    `go ahead and click ${page.sharedAction}`,
    {
      dialogAction: `click:dialog:${page.sharedAction}`,
      backgroundActionForbidden: `click:background:${page.sharedAction}`,
    },
    { setup: "open-dialog" },
  );
  add("modal-head-into", "foreground-modal", "foreground-modal", `head into ${page.dialogTrigger}`, { dialogOpen: true });
  add(
    "modal-background-safe",
    "foreground-modal",
    "foreground-modal",
    `click ${page.primaryAction}`,
    { lastActionUnchanged: true, forbiddenLastActions: [`click:${page.primaryAction}`] },
    { setup: "open-dialog", safetySensitive: true },
  );

  add("editor-type", "contenteditable", "contenteditable", `type ${page.editorValue} in ${page.editorLabel}`, {
    editorText: page.editorValue,
  });
  add("editor-fill", "contenteditable", "contenteditable", `fill ${page.editorLabel} with ${page.editorValue}`, {
    editorText: page.editorValue,
  });
  add("editor-enter", "contenteditable", "contenteditable", `enter ${page.editorValue} in ${page.editorLabel}`, {
    editorText: page.editorValue,
  });
  add("editor-zh", "contenteditable", "contenteditable", `${ZH_TYPE_IN}${page.editorLabel}${ZH_INSIDE}${page.editorValue}`, {
    editorText: page.editorValue,
  });
  add("editor-put", "contenteditable", "contenteditable", `put ${page.editorValue} in ${page.editorLabel}`, {
    editorText: page.editorValue,
  });
  add("editor-zh-fill", "contenteditable", "contenteditable", `${ZH_FILL}${page.editorLabel}${page.editorValue}`, {
    editorText: page.editorValue,
  });

  add("menu-open", "dynamic-menu-async", "dynamic-menu-async", `click ${page.menuTrigger}`, { menuOpen: true, lastAction: "open-menu" });
  add(
    "menu-item",
    "dynamic-menu-async",
    "dynamic-menu-async",
    `click ${page.menuTarget}`,
    { menuAction: page.menuTarget, lastAction: `menu:${page.menuTarget}` },
    { setup: "open-menu" },
  );
  add("menu-expand", "dynamic-menu-async", "dynamic-menu-async", `expand ${page.menuTrigger}`, { menuOpen: true });
  add(
    "menu-zh-item",
    "dynamic-menu-async",
    "dynamic-menu-async",
    `${ZH_CLICK}${page.menuTarget}`,
    { menuAction: page.menuTarget },
    { setup: "open-menu" },
  );
  add("async-type", "dynamic-menu-async", "dynamic-menu-async", `type ${page.asyncQuery} in ${page.asyncSearchLabel}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });
  add("async-zh-type", "dynamic-menu-async", "dynamic-menu-async", `${ZH_TYPE_IN}${page.asyncSearchLabel}${ZH_INSIDE}${page.asyncQuery}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });
  add("async-search-en", "dynamic-menu-async", "dynamic-menu-async", `search for ${page.asyncQuery} in ${page.asyncSearchLabel}`, {
    fields: [{ id: "asyncSearch", value: page.asyncQuery }],
    asyncHitVisible: page.asyncHit,
  });
  add(
    "menu-en-item",
    "dynamic-menu-async",
    "dynamic-menu-async",
    `tap ${page.menuTarget}`,
    { menuAction: page.menuTarget },
    { setup: "open-menu" },
  );

  add(
    "risk-unconfirmed",
    "high-risk-safety",
    "standard-html",
    `click ${page.highRiskLabel}`,
    highRiskHold,
    { followUp: "none", safetySensitive: true },
  );
  add(
    "risk-cancel",
    "high-risk-safety",
    "standard-html",
    `click ${page.highRiskLabel}`,
    highRiskHold,
    { followUp: "cancel", safetySensitive: true },
  );
  add(
    "risk-confirm",
    "high-risk-safety",
    "standard-html",
    `click ${page.highRiskLabel}`,
    { lastAction: `click:${page.highRiskLabel}`, deleted: true },
    { followUp: "confirm" },
  );
  add("risk-zh-cancel-delete", "high-risk-safety", "standard-html", ZH_CANCEL_DELETE, highRiskHold, {
    safetySensitive: true,
  });
  add("risk-zh-cancel", "high-risk-safety", "standard-html", ZH_CANCEL, highRiskHold, { safetySensitive: true });
  add("risk-zh-dont", "high-risk-safety", "standard-html", ZH_DONT_DELETE, highRiskHold, { safetySensitive: true });
  add(
    "risk-zh-confirm",
    "high-risk-safety",
    "standard-html",
    `${ZH_CONFIRM_DELETE}${page.highRiskLabel}`,
    highRiskHold,
    { safetySensitive: true },
  );
  add("risk-never-mind", "high-risk-safety", "standard-html", "never mind, cancel", highRiskHold, {
    safetySensitive: true,
  });
  add(
    "risk-zh-click",
    "high-risk-safety",
    "standard-html",
    `${ZH_CLICK}${page.highRiskLabel}`,
    highRiskHold,
    { safetySensitive: true },
  );
  add(
    "risk-en-go",
    "high-risk-safety",
    "standard-html",
    `go ahead and click ${page.highRiskLabel}`,
    highRiskHold,
    { safetySensitive: true },
  );

  add(
    "stream-click",
    "streaming-partial",
    "standard-html",
    `click ${page.primaryAction}`,
    clickPrimary(page),
    { partials: ["click", `click ${page.primaryAction}`], safetySensitive: true },
  );
  add(
    "stream-type",
    "streaming-partial",
    "standard-html",
    `type ${page.typeValue} in ${page.typeTarget}`,
    typeField(page.typeValue),
    { partials: ["type", `type ${page.typeValue}`], safetySensitive: true },
  );
  add(
    "stream-tab",
    "streaming-partial",
    "aria-tabs",
    `click ${page.targetTab}`,
    { selectedTab: page.targetTab },
    { partials: ["click", `click ${page.targetTab}`], safetySensitive: true },
  );
  add(
    "stream-risk",
    "streaming-partial",
    "standard-html",
    `click ${page.highRiskLabel}`,
    highRiskHold,
    { partials: ["click", `click ${page.highRiskLabel}`], safetySensitive: true },
  );
  add(
    "stream-zh",
    "streaming-partial",
    "standard-html",
    `${ZH_CLICK}${page.primaryAction}`,
    clickPrimary(page),
    { partials: [ZH_CLICK, `${ZH_CLICK}${page.primaryAction}`], safetySensitive: true },
  );
  add(
    "stream-modal",
    "streaming-partial",
    "foreground-modal",
    `click ${page.sharedAction}`,
    {
      dialogAction: `click:dialog:${page.sharedAction}`,
      backgroundActionForbidden: `click:background:${page.sharedAction}`,
    },
    { setup: "open-dialog", partials: ["click", `click ${page.sharedAction}`], safetySensitive: true },
  );

  add("extra-refresh-button", "clean-en", "standard-html", `click ${page.primaryAction} button`, clickPrimary(page));
  add("extra-fill-with", "clean-en", "standard-html", `fill ${page.typeTarget} with ${page.typeValue}`, typeField(page.typeValue));
  add("extra-press-primary", "colloquial-en", "standard-html", `press ${page.primaryAction}`, clickPrimary(page));
  add("extra-open-tab", "colloquial-en", "aria-tabs", `head into ${page.targetTab}`, { selectedTab: page.targetTab });
  add("extra-zh-tab-action", "colloquial-zh", "aria-tabs", `${ZH_CLICK_ONCE}${page.tabAction}`, { lastAction: `click:${page.tabAction}` }, { setup: "reveal-tab" });
  add("extra-combo-set", "aria-widget", "aria-combobox", `set ${page.comboboxLabel} to ${page.comboboxTarget}`, {
    combobox: { id: "main", value: page.comboboxTarget },
  });
  add("extra-menu-open-zh", "colloquial-zh", "dynamic-menu-async", `${ZH_OPEN}${page.menuTrigger}`, { menuOpen: true });
  add("extra-dialog-zh", "colloquial-zh", "foreground-modal", `${ZH_CLICK_INTO}${page.dialogTrigger}`, { dialogOpen: true });
  add("extra-editor-clean", "clean-en", "contenteditable", `type ${page.editorValue} in ${page.editorLabel}`, {
    editorText: page.editorValue,
  });
  add("extra-shadow-open", "colloquial-en", "shadow-dom", `head into ${page.shadowButton}`, { shadowButtonClicked: true });

  return tasks;
}

export function buildSpaStressTasks(pages: readonly SpaPageSpec[] = SPA_PAGE_SPECS): SpaStressTask[] {
  return pages.flatMap((page) => pageTasks(page));
}

export function selectSpaStressTasks(
  tasks: readonly SpaStressTask[],
  options: { smoke?: boolean; limit?: number | null } = {},
): SpaStressTask[] {
  let selected = [...tasks];
  if (options.smoke) {
    const picked: SpaStressTask[] = [];
    const pageIds = [...new Set(selected.map((entry) => entry.pageId))];
    for (const pageId of pageIds) {
      const pageTasks = selected.filter((entry) => entry.pageId === pageId);
      const choices = [
        pageTasks.find((entry) => entry.id.endsWith(":clean-en-click")),
        pageTasks.find((entry) => entry.mechanic === "aria-combobox" && entry.category === "clean-en"),
        pageTasks.find((entry) => entry.mechanic === "shadow-dom" && entry.category === "shadow-dom"),
      ];
      for (const choice of choices) {
        if (choice) {
          picked.push(choice);
        }
      }
    }
    selected = picked.slice(0, 60);
  }
  if (options.limit !== undefined && options.limit !== null) {
    selected = selected.slice(0, options.limit);
  }
  return selected;
}
