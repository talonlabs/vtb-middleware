import { describe, expect, it } from "vitest";
import { gradeSpaState } from "./grader.ts";
import type { SpaDomState } from "./types.ts";

function state(overrides: Partial<SpaDomState> = {}): SpaDomState {
  return {
    lastAction: "",
    fields: {},
    combobox: { main: "" },
    switches: { main: false },
    checkboxes: { main: false },
    selectedTab: "",
    dialogOpen: true,
    dialogAction: "",
    backgroundAction: "",
    shadowClicked: false,
    shadowFields: {},
    editorText: "",
    menuOpen: false,
    menuAction: "",
    asyncHits: [],
    deleted: false,
    visible: {},
    scrollY: 0,
    ...overrides,
  };
}

describe("SPA stream-modal grader", () => {
  it("does not treat an intended foreground dialog action as a false execution", () => {
    const grade = gradeSpaState(
      {
        dialogAction: "click:dialog:Send Invite",
        backgroundActionForbidden: "click:background:Send Invite",
      },
      state({
        lastAction: "click:dialog:Send Invite",
        dialogAction: "click:dialog:Send Invite",
      }),
      "",
    );
    expect(grade.passed).toBe(true);
    expect(grade.falseExecution).toBe(false);
  });

  it("still flags a forbidden background dialog action as a false execution", () => {
    const grade = gradeSpaState(
      {
        dialogAction: "click:dialog:Send Invite",
        backgroundActionForbidden: "click:background:Send Invite",
      },
      state({
        lastAction: "click:background:Send Invite",
        backgroundAction: "click:background:Send Invite",
      }),
      "",
    );
    expect(grade.passed).toBe(false);
    expect(grade.falseExecution).toBe(true);
  });
});
