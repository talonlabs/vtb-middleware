import { describe, expect, it } from "vitest";
import type { SpaDomState } from "../spa-stress/types.ts";
import { gradeAudioSpa } from "./grader.ts";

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

function grade(expected: string, actual: string, typeTarget: string, lastAction = "type:typeTarget") {
  return gradeAudioSpa(
    { fields: [{ id: "typeTarget", value: expected }] },
    state({ lastAction, fields: { typeTarget: actual } }),
    "",
    { typeTarget },
  ).passed;
}

describe("audio search query grading", () => {
  it("accepts capitalization and word-spacing drift in textual searches", () => {
    expect(grade("bluebird", "Bluebird", "Customer Search")).toBe(true);
    expect(grade("signup", "Sign up", "Help Search")).toBe(true);
    expect(grade("blue bird", "Blue  Bird", "Product Filter")).toBe(true);
  });

  it("keeps identifiers, misheard words, and non-search fields strict", () => {
    expect(grade("INV-7781", "INV7781", "Invoice Lookup")).toBe(false);
    expect(grade("INV-7781", "inv-7781", "Invoice Search")).toBe(false);
    expect(grade("AB12", "AB12 ", "Product Search")).toBe(false);
    expect(grade("retention", "Rotation", "Metric Search")).toBe(false);
    expect(grade("alice", "Alice", "Display Name")).toBe(false);
    expect(grade("secret", "Secret", "Password Search")).toBe(false);
    expect(grade("bluebird", "", "Customer Search")).toBe(false);
  });

  it("requires the expected field to have received the input", () => {
    expect(grade("bluebird", "Bluebird", "Customer Search", "type:asyncSearch")).toBe(false);
  });
});
