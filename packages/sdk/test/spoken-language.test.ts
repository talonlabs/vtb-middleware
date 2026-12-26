import { describe, expect, it } from "vitest";
import type { DOMSnapshot, InteractiveElement } from "@talonlabs/protocol";
import { SCHEMA_VERSION } from "@talonlabs/protocol";
import { buildVoiceInput } from "../src/voice-input.ts";
import { cleanUtterance, createSdkIntentNormalizer, parseCommand } from "../src/intent-normalizer.ts";
import { SessionMemory } from "../src/session-memory.ts";
import {
  dedupeRestartedAsrTranscript,
  preprocessSpokenUtterance,
  resolveSelfCorrection,
} from "../src/spoken-language.ts";

const ZH_OPEN = "\u6253\u5f00";
const ZH_ENTER = "\u8fdb\u5165";
const ZH_SWITCH = "\u5207\u5230";
const ZH_FILL = "\u5e2e\u6211\u586b\u4e00\u4e0b";
const ZH_UNCHECK = "\u53d6\u6d88\u52fe\u9009";
const ZH_SEARCH = "\u641c\u4e00\u4e0b";
const ZH_SCROLL = "\u5f80\u4e0b\u6ed1\u627e\u5230";
const ZH_CLOSE = "\u5173\u6389";
const ZH_CORRECTION = "\u4e0d\u5bf9\uff0c\u70b9\u51fb Submit";

describe("spoken language preprocessing and colloquial parsing", () => {
  it("keeps the corrected clause after English and Chinese ASR repairs", () => {
    expect(resolveSelfCorrection("uh actually click Submit")).toMatch(/click Submit/i);
    expect(resolveSelfCorrection("wait no, type hello in Email")).toMatch(/type hello in Email/i);
    expect(resolveSelfCorrection("type hello in search. weight no type Q4 launch")).toMatch(
      /type Q4 launch/i,
    );
    expect(resolveSelfCorrection(ZH_CORRECTION)).toContain("Submit");
    expect(preprocessSpokenUtterance("go ahead and open Settings")).toMatch(/open Settings/i);
  });

  it("repairs no/know I mean self-corrections even when the second verb is dropped", () => {
    expect(
      parseCommand(
        cleanUtterance("Click members know I mean click refresh board"),
        "Click members know I mean click refresh board",
      ),
    ).toMatchObject({ action: "click", target: "refresh board" });
    expect(
      parseCommand(
        cleanUtterance("click Members no I mean click Refresh Board"),
        "click Members no I mean click Refresh Board",
      ),
    ).toMatchObject({ action: "click", target: "refresh board" });
    // Whisper often drops the repeated click verb after the repair marker.
    expect(
      parseCommand(
        cleanUtterance("Click members know I mean refresh board"),
        "Click members know I mean refresh board",
      ),
    ).toMatchObject({ action: "click", target: "refresh board" });
    expect(
      parseCommand(
        cleanUtterance("click Members no I mean Refresh Board"),
        "click Members no I mean Refresh Board",
      ),
    ).toMatchObject({ action: "click", target: "refresh board" });
  });

  it("dedupes restarted ASR command clauses without eating emails", () => {
    expect(dedupeRestartedAsrTranscript("Type Q4. Type Q4 launch")).toBe("Type Q4 launch");
    expect(preprocessSpokenUtterance("\u628a\u6211Type-Tune-S launching Workspace Query.")).toMatch(
      /type Q4 launch in workspace query/i,
    );
    expect(
      parseCommand(
        cleanUtterance(preprocessSpokenUtterance("Start Workspace Query, \u8f93\u5165, QCelunch.")),
        preprocessSpokenUtterance("Start Workspace Query, \u8f93\u5165, QCelunch."),
      ),
    ).toMatchObject({ action: "type", value: "Q4 launch" });
    expect(
      parseCommand(
        cleanUtterance(preprocessSpokenUtterance("\u628a\u6211Type Tuse Launching Workspace Query.")),
        preprocessSpokenUtterance("\u628a\u6211Type Tuse Launching Workspace Query."),
      ),
    ).toMatchObject({ action: "type", value: "Q4 launch", target: "workspace query" });
    expect(dedupeRestartedAsrTranscript("Click Ref. Click Refresh Board")).toBe("Click Refresh Board");
    expect(dedupeRestartedAsrTranscript("type user.name@example.com into Email")).toContain(
      "user.name@example.com",
    );
  });

  it("tolerates ASR preposition drift and leading junk", () => {
    expect(
      parseCommand(
        cleanUtterance("Type Q4 launch and workspace query"),
        "Type Q4 launch and workspace query",
      ),
    ).toMatchObject({
      action: "type",
      value: "Q4 launch",
      target: "workspace query",
    });
    expect(
      parseCommand(
        cleanUtterance("Select Editor for Member role"),
        "Select Editor for Member role",
      ),
    ).toMatchObject({
      action: "select",
      value: "Editor",
    });
    expect(
      parseCommand(
        cleanUtterance("But we'll select Editor from Member role"),
        "But we'll select Editor from Member role",
      ),
    ).toMatchObject({
      action: "select",
      value: "Editor",
    });
    expect(
      parseCommand(cleanUtterance("a select editor for member role"), "a select editor for member role"),
    ).toMatchObject({
      action: "select",
      value: "editor",
    });
  });

  it("parses traditional Chinese click/type/toggle verbs", () => {
    const zhClickTrad = "\u9ede\u64ca Refresh Board";
    const zhTypeTrad = "\u5728PromoCode\u91cc\uff0c\u8f38\u5165Ride 20";
    const zhOnTrad = "\u958b\u555f Email Alerts";
    expect(parseCommand(cleanUtterance(zhClickTrad), zhClickTrad).action).toBe("click");
    expect(parseCommand(cleanUtterance(zhTypeTrad), zhTypeTrad)).toMatchObject({
      action: "type",
      value: "RIDE20",
    });
    expect(parseCommand(cleanUtterance(zhOnTrad), zhOnTrad)).toMatchObject({
      action: "click",
      parameters: { desiredChecked: true },
    });
  });

  it("rebuilds Chinese search after wait-no value repairs", () => {
    const utterance = `${ZH_SEARCH}Alan \u7b49\u4e0b\u4e0d\u5bf9\u4e0d\u5bf9\uff0c\u662f Ada`;
    expect(resolveSelfCorrection(utterance)).toBe(`${ZH_SEARCH}Ada`);
    expect(parseCommand(cleanUtterance(utterance), utterance)).toMatchObject({
      action: "type",
      value: "Ada",
      target: "Search",
    });
  });

  it("parses colloquial English navigation, toggle, type, and search commands", () => {
    expect(parseCommand(cleanUtterance("go ahead and open Settings"), "go ahead and open Settings")).toMatchObject({
      action: "click",
    });
    expect(parseCommand(cleanUtterance("head into Billing"), "head into Billing").target?.toLowerCase()).toContain(
      "billing",
    );
    expect(parseCommand(cleanUtterance("flip on Email Alerts"), "flip on Email Alerts")).toMatchObject({
      action: "click",
      parameters: { desiredChecked: true },
    });
    expect(parseCommand(cleanUtterance("turn off Email Alerts"), "turn off Email Alerts")).toMatchObject({
      parameters: { desiredChecked: false },
    });
    expect(parseCommand(cleanUtterance("put SAVE20 in Promo Code"), "put SAVE20 in Promo Code")).toMatchObject({
      action: "type",
      value: "SAVE20",
    });
    expect(parseCommand(cleanUtterance("search for mira"), "search for mira")).toMatchObject({
      action: "type",
      value: "mira",
    });
    expect(parseCommand(cleanUtterance("scroll down to Archive Space"), "scroll down to Archive Space")).toMatchObject({
      action: "scroll",
      target: "archive space",
    });
    expect(parseCommand(cleanUtterance("sorry flip on Gift Wrap"), "sorry flip on Gift Wrap").target).toMatch(
      /Gift Wrap/i,
    );
  });

  it("parses colloquial Chinese and code-switched commands", () => {
    expect(parseCommand(cleanUtterance(`${ZH_OPEN} Refresh Board`), `${ZH_OPEN} Refresh Board`).action).toBe("click");
    expect(parseCommand(cleanUtterance(`${ZH_ENTER} Billing`), `${ZH_ENTER}Billing`).action).toBe("click");
    expect(parseCommand(cleanUtterance(`${ZH_SWITCH} Billing`), `${ZH_SWITCH}Billing`).target).toContain("Billing");
    expect(parseCommand(cleanUtterance(`${ZH_UNCHECK} Pin Sidebar`), `${ZH_UNCHECK}Pin Sidebar`)).toMatchObject({
      action: "click",
      parameters: { desiredChecked: false },
    });
    expect(parseCommand(cleanUtterance(`${ZH_SEARCH} mira`), `${ZH_SEARCH}mira`).action).toBe("type");
    expect(parseCommand(cleanUtterance(`${ZH_SCROLL} Archive`), `${ZH_SCROLL}Archive`).action).toBe("scroll");
    expect(parseCommand(cleanUtterance(`${ZH_CLOSE} dialog`), `${ZH_CLOSE} dialog`).target).toBe("Close Dialog");
    expect(parseCommand(cleanUtterance(`${ZH_FILL} Query`), `${ZH_FILL}Query`).action).toBe("type");
    expect(parseCommand(cleanUtterance("select Editor \u6362\u6210"), "select Editor \u6362\u6210")).toMatchObject({
      action: "select",
      value: "Editor",
    });
  });

  it("does not treat uncheck phrasing as a cancel turn", () => {
    expect(parseCommand(cleanUtterance(`${ZH_UNCHECK} Pin Sidebar`), `${ZH_UNCHECK}Pin Sidebar`).action).not.toBe(
      "cancel",
    );
    expect(parseCommand(cleanUtterance("never mind, cancel"), "never mind, cancel").action).toBe("cancel");
  });

  it("strips leading ASR fillers and ellipsis without dropping click Like", () => {
    expect(parseCommand(cleanUtterance("uh like click Actions"), "uh like click Actions")).toMatchObject({
      action: "click",
    });
    expect(parseCommand(cleanUtterance("uh like click Actions"), "uh like click Actions").target?.toLowerCase()).toBe(
      "actions",
    );
    expect(parseCommand(cleanUtterance("uh... type Dana in Contact Name"), "uh... type Dana in Contact Name")).toMatchObject(
      {
        action: "type",
        value: "Dana",
      },
    );
    expect(
      parseCommand(cleanUtterance("uh... type Dana in Contact Name"), "uh... type Dana in Contact Name").target?.toLowerCase(),
    ).toContain("contact name");
    const zhEllipsisType = "\u90a3\u4e2a\u2026\u5443\u2026type Edinburgh in Search";
    expect(parseCommand(cleanUtterance(zhEllipsisType), zhEllipsisType)).toMatchObject({
      action: "type",
      value: "Edinburgh",
      target: "Search",
    });
    const zhJustOpen = "\u5c31\u662f\u6253\u5f00HTML";
    expect(parseCommand(cleanUtterance(zhJustOpen), zhJustOpen)).toMatchObject({
      action: "click",
    });
    expect(parseCommand(cleanUtterance(zhJustOpen), zhJustOpen).target?.toLowerCase()).toContain("html");
    expect(parseCommand(cleanUtterance("click Like"), "click Like").target?.toLowerCase()).toBe("like");
  });

  it("repairs letter-stuttered command verbs from ASR", () => {
    expect(preprocessSpokenUtterance("c-click HTML")).toBe("click HTML");
    expect(parseCommand(cleanUtterance("c-click HTML"), "c-click HTML")).toMatchObject({
      action: "click",
    });
    expect(parseCommand(cleanUtterance("c-click HTML"), "c-click HTML").target?.toLowerCase()).toBe("html");
    expect(preprocessSpokenUtterance("t-type Ada in Search").toLowerCase()).toContain("type");
    expect(preprocessSpokenUtterance("x-click HTML")).toBe("x-click HTML");
  });

  it("resolves explicit type-in-Search onto a unique searchbox over a header textbox", async () => {
    const snapshot: DOMSnapshot = {
      schemaVersion: SCHEMA_VERSION,
      snapshotId: "snap_search",
      sessionId: "sess_search",
      url: "https://example.test",
      title: "Search",
      capturedAt: "2026-12-26T00:00:00.000Z",
      viewport: { width: 1280, height: 720 },
      elements: [
        searchControl({
          elementId: "header-search",
          role: "textbox",
          accessibleName: "Search...",
        }),
        searchControl({
          elementId: "site-search",
          role: "searchbox",
          accessibleName: "Find Part",
          attributes: { type: "search" },
        }),
      ],
    };
    const normalizer = createSdkIntentNormalizer(new SessionMemory("sess_search"), {
      captureSnapshot: async () => snapshot,
    });
    const intent = await normalizer.normalize(
      buildVoiceInput({
        sessionId: "sess_search",
        utteranceId: "utt_search",
        sequence: 1,
        raw: "type Edinburgh in Search",
      }),
      { sessionId: "sess_search", utteranceId: "utt_search", signal: new AbortController().signal },
    );
    expect(intent.action).toBe("type");
    expect(intent.target?.nameHint).toBe("Find Part");
    expect(intent.target?.roleHint).toBe("searchbox");
    expect(intent.parameters.text).toBe("Edinburgh");
  });
});

function searchControl(
  partial: Pick<InteractiveElement, "elementId" | "role" | "accessibleName"> & Partial<InteractiveElement>,
): InteractiveElement {
  return {
    fingerprint: `fp_${partial.elementId}`,
    text: partial.accessibleName,
    tagName: "input",
    attributes: { id: partial.elementId, ...(partial.attributes ?? {}) },
    boundingBox: { x: 8, y: 8, width: 160, height: 32 },
    visible: true,
    enabled: true,
    focused: false,
    duplicateName: {
      ambiguous: false,
      duplicateCount: 1,
      sharedAccessibleName: null,
      disambiguationKeys: [],
    },
    ...partial,
  };
}
