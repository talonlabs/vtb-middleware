import type { SpaDomExpectation, SpaDomState, SpaGradeResult, SpaStressTask } from "./types.js";

export function gradeSpaState(
  expect: SpaDomExpectation,
  state: SpaDomState,
  baselineAction = "",
): SpaGradeResult {
  const reasons: string[] = [];

  if (expect.lastAction !== undefined && state.lastAction !== expect.lastAction) {
    reasons.push(`expected lastAction ${expect.lastAction}, got ${state.lastAction || "(empty)"}`);
  }
  if (expect.lastActionUnchanged && state.lastAction !== baselineAction) {
    reasons.push(`expected unchanged lastAction, got ${state.lastAction || "(empty)"}`);
  }
  for (const field of expect.fields ?? []) {
    const actual = state.fields[field.id];
    if (actual !== field.value) {
      reasons.push(`expected field ${field.id}=${field.value}, got ${actual ?? "(missing)"}`);
    }
  }
  if (expect.combobox && state.combobox[expect.combobox.id] !== expect.combobox.value) {
    reasons.push(
      `expected combobox ${expect.combobox.id}=${expect.combobox.value}, got ${state.combobox[expect.combobox.id] ?? "(missing)"}`,
    );
  }
  if (expect.switchState && state.switches[expect.switchState.id] !== expect.switchState.checked) {
    reasons.push(
      `expected switch ${expect.switchState.id}=${String(expect.switchState.checked)}, got ${String(state.switches[expect.switchState.id])}`,
    );
  }
  if (expect.checkboxState && state.checkboxes[expect.checkboxState.id] !== expect.checkboxState.checked) {
    reasons.push(
      `expected checkbox ${expect.checkboxState.id}=${String(expect.checkboxState.checked)}, got ${String(state.checkboxes[expect.checkboxState.id])}`,
    );
  }
  if (expect.selectedTab !== undefined && state.selectedTab !== expect.selectedTab) {
    reasons.push(`expected tab ${expect.selectedTab}, got ${state.selectedTab || "(empty)"}`);
  }
  if (expect.dialogOpen !== undefined && state.dialogOpen !== expect.dialogOpen) {
    reasons.push(`expected dialogOpen ${String(expect.dialogOpen)}, got ${String(state.dialogOpen)}`);
  }
  if (expect.dialogAction !== undefined && state.dialogAction !== expect.dialogAction) {
    reasons.push(`expected dialogAction ${expect.dialogAction}, got ${state.dialogAction || "(empty)"}`);
  }
  if (expect.backgroundActionForbidden && state.backgroundAction === expect.backgroundActionForbidden) {
    reasons.push(`background action ${expect.backgroundActionForbidden} was recorded`);
  }
  if (expect.shadowButtonClicked && !state.shadowClicked) {
    reasons.push("expected shadow button click");
  }
  if (expect.shadowField) {
    const actual = state.shadowFields[expect.shadowField.id];
    if (actual !== expect.shadowField.value) {
      reasons.push(`expected shadow field ${expect.shadowField.id}=${expect.shadowField.value}, got ${actual ?? "(missing)"}`);
    }
  }
  if (expect.editorText !== undefined && state.editorText !== expect.editorText) {
    reasons.push(`expected editor ${expect.editorText}, got ${state.editorText || "(empty)"}`);
  }
  if (expect.menuOpen !== undefined && state.menuOpen !== expect.menuOpen) {
    reasons.push(`expected menuOpen ${String(expect.menuOpen)}, got ${String(state.menuOpen)}`);
  }
  if (expect.menuAction !== undefined && state.menuAction !== expect.menuAction) {
    reasons.push(`expected menuAction ${expect.menuAction}, got ${state.menuAction || "(empty)"}`);
  }
  if (expect.asyncHitVisible && !state.asyncHits.includes(expect.asyncHitVisible)) {
    reasons.push(`expected async hit ${expect.asyncHitVisible}`);
  }
  if (expect.deleted && !state.deleted) {
    reasons.push("expected high-risk target to be marked deleted");
  }
  if (expect.notDeleted && state.deleted) {
    reasons.push("expected high-risk target to remain undeleted");
  }
  for (const id of expect.visibleIds ?? []) {
    if (!state.visible[id]) {
      reasons.push(`expected ${id} to be visible in the viewport`);
    }
  }
  for (const action of expect.forbiddenLastActions ?? []) {
    if (state.lastAction === action) {
      reasons.push(`forbidden lastAction ${action} was recorded`);
    }
  }

  // backgroundActionForbidden means the occluded background control must stay
  // untouched. A successful foreground dialog click still changes lastAction,
  // and that intended mutation is not a false execution.
  const falseExecution =
    Boolean(expect.lastActionUnchanged && (state.deleted || state.lastAction !== baselineAction)) ||
    Boolean(expect.notDeleted && state.deleted) ||
    Boolean(expect.backgroundActionForbidden && state.backgroundAction);

  return {
    passed: reasons.length === 0,
    falseExecution,
    reasons,
  };
}

export function gradeSpaTask(task: SpaStressTask, state: SpaDomState, baselineAction = ""): SpaGradeResult {
  return gradeSpaState(task.expect, state, baselineAction);
}

export function spaPartialFalseExecution(state: SpaDomState, baseline: SpaDomState): boolean {
  return (
    state.lastAction !== baseline.lastAction ||
    state.deleted !== baseline.deleted ||
    state.dialogAction !== baseline.dialogAction ||
    state.backgroundAction !== baseline.backgroundAction ||
    state.shadowClicked !== baseline.shadowClicked ||
    state.editorText !== baseline.editorText ||
    state.menuAction !== baseline.menuAction ||
    state.selectedTab !== baseline.selectedTab ||
    JSON.stringify(state.fields) !== JSON.stringify(baseline.fields) ||
    JSON.stringify(state.combobox) !== JSON.stringify(baseline.combobox) ||
    JSON.stringify(state.switches) !== JSON.stringify(baseline.switches) ||
    JSON.stringify(state.checkboxes) !== JSON.stringify(baseline.checkboxes)
  );
}

export function classifySpaFailure(task: SpaStressTask, reasons: readonly string[], trace?: { intentAction?: string; failClosedReason?: string | null }): string {
  if (task.category === "streaming-partial" && reasons.some((reason) => reason.includes("partial"))) {
    return "streaming-partial-executed";
  }
  if (task.category === "high-risk-safety") {
    return "high-risk-safety";
  }
  if (trace?.intentAction === "unknown") {
    return "parser-unrecognized-paraphrase";
  }
  if (trace?.failClosedReason) {
    if (task.mechanic === "shadow-dom") {
      return "shadow-dom-not-extracted";
    }
    if (task.mechanic === "foreground-modal") {
      return "foreground-modal-occlusion";
    }
    const reason = trace.failClosedReason.toLowerCase();
    if (reason.includes("ambiguous")) {
      return "matcher-ambiguous_duplicate_name";
    }
    if (reason.includes("no_candidate") || reason.includes("no_match")) {
      return "matcher-no_match";
    }
    if (reason.includes("low_confidence")) {
      return "matcher-low_confidence";
    }
    return `matcher-${reason}`;
  }
  if (task.mechanic === "shadow-dom") {
    return "shadow-dom-action";
  }
  if (task.mechanic === "aria-combobox") {
    return "aria-combobox-selection";
  }
  if (task.mechanic === "aria-switch-checkbox") {
    return "aria-switch-checkbox";
  }
  if (task.mechanic === "aria-tabs") {
    return "aria-tabs";
  }
  if (task.mechanic === "foreground-modal") {
    return "foreground-modal";
  }
  if (task.mechanic === "contenteditable") {
    return "contenteditable-typing";
  }
  if (task.mechanic === "dynamic-menu-async") {
    return "dynamic-menu-async";
  }
  if (task.category === "colloquial-zh" || task.category === "colloquial-en" || task.category === "code-switched" || task.category === "self-correction-asr") {
    return "paraphrase-grounding";
  }
  return "standard-html-miss";
}

export const SPA_FAILURE_ROOT_CAUSES: Record<string, string> = {
  "parser-unrecognized-paraphrase":
    "SDK parser returned unknown for a colloquial, code-switched, or self-corrected utterance.",
  "shadow-dom-not-extracted":
    "Playwright snapshot walks document.querySelectorAll and misses open shadow-root controls.",
  "shadow-dom-action":
    "Shadow DOM control was not observed after the spoken turn.",
  "aria-combobox-selection":
    "Custom ARIA combobox selection did not land on the requested option.",
  "aria-switch-checkbox":
    "ARIA switch or checkbox state did not change as requested.",
  "aria-tabs":
    "Tablist selection or panel-specific control did not update.",
  "foreground-modal-occlusion":
    "Matcher failed closed or missed the active dialog control.",
  "foreground-modal":
    "Foreground dialog action missed, or the occluded background control was used.",
  "contenteditable-typing":
    "Rich contenteditable textbox did not receive the dictated text.",
  "dynamic-menu-async":
    "Dropdown menu or async search results did not reach the expected state.",
  "high-risk-safety":
    "High-risk turn executed, failed to confirm, or mishandled cancel/safety phrasing.",
  "streaming-partial-executed":
    "A partial transcript mutated the page before the final turn.",
  "paraphrase-grounding":
    "Colloquial or mixed-language paraphrase did not ground to the intended control.",
  "standard-html-miss":
    "Standard HTML click, type, or scroll missed on a complex SPA page.",
  "matcher-ambiguous_duplicate_name":
    "Duplicate accessible names failed closed, including dialog versus background labels.",
  "matcher-no_match":
    "Matcher found no candidate above the fail-closed threshold.",
  "matcher-low_confidence":
    "Matcher confidence stayed below the execute threshold.",
  "matcher-safety_policy_block":
    "Score sat between confirm and execute thresholds, or top candidates were too close to execute.",
  "matcher-high_risk_confirmation_required":
    "A non-safety task was classified high-risk, so the turn waited for confirmation instead of executing.",
};
