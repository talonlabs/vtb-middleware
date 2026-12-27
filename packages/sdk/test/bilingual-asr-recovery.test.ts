import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type DOMSnapshot, type InteractiveElement } from "@talonlabs/protocol";
import { bilingualAsrFallback } from "../src/asr-fallback.ts";
import {
  buildBilingualFallbackPrompt,
  buildDomAsrContextPrompt,
} from "../src/asr-context-prompt.ts";
import { resolveDomCommandFallback } from "../src/dom-command-fallback.ts";
import { cleanUtterance, createSdkIntentNormalizer, parseCommand } from "../src/intent-normalizer.ts";
import { SessionMemory } from "../src/session-memory.ts";
import { buildVoiceInput } from "../src/voice-input.ts";

function el(id: string, role: string, name: string, overrides: Partial<InteractiveElement> = {}): InteractiveElement {
  return {
    elementId: id,
    fingerprint: "fp_" + id,
    role,
    accessibleName: name,
    text: name,
    tagName: role === "textbox" ? "input" : "button",
    attributes: {},
    boundingBox: { x: 0, y: 0, width: 40, height: 20 },
    visible: true,
    enabled: true,
    focused: false,
    duplicateName: { ambiguous: false, duplicateCount: 1, sharedAccessibleName: null, disambiguationKeys: [] },
    ...overrides,
  };
}

function snapshot(elements: InteractiveElement[]): DOMSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    snapshotId: "snap_recovery",
    sessionId: "sess_recovery",
    url: "https://example.test/",
    title: "Test",
    capturedAt: "2026-12-27T00:00:00.000Z",
    viewport: { width: 1280, height: 720 },
    elements,
  };
}

const page = snapshot([
  el("t1", "tab", "Billing"),
  el("t2", "tab", "Activity"),
  el("t3", "tab", "Delete Archive"),
  el("b1", "button", "Publish"),
  el("f1", "textbox", "Customer Search"),
  el("t4", "tab", "Hidden Section", { visible: false }),
]);

async function normalize(raw: string, snap: DOMSnapshot = page) {
  const normalizer = createSdkIntentNormalizer(new SessionMemory(), {
    captureSnapshot: async () => snap,
  });
  return normalizer.normalize(
    buildVoiceInput({ sessionId: "sess_recovery", utteranceId: "utt_1", sequence: 1, raw }),
    { sessionId: "sess_recovery", utteranceId: "utt_1", signal: new AbortController().signal },
  );
}

function parse(raw: string) {
  return parseCommand(cleanUtterance(raw), raw);
}

describe("bilingual ASR command recovery", () => {
  it.each([
    ["\u5207\u6362\u5230 Billing", "Billing"],
    ["\u5207\u63db\u5230, Activity.", "Activity"],
    ["\u8df3\u8f6c\u5230 Billing", "Billing"],
    ["\u5207\u5230,Activity.", "Activity"],
  ])("parses Chinese navigation synonym %s", (raw, target) => {
    expect(parse(raw)).toMatchObject({ action: "click", target });
  });

  it("preserves checkbox polarity across traditional and simplified verbs", () => {
    expect(parse("\u52fe\u9078 Receive Updates")).toMatchObject({
      action: "click",
      target: "Receive Updates",
      parameters: { desiredChecked: true },
    });
    expect(parse("\u53d6\u6d88\u52fe\u9078 Receive Updates")).toMatchObject({
      action: "click",
      target: "Receive Updates",
      parameters: { desiredChecked: false },
    });
    expect(parse("\u5f00\u555f Receive Updates")).toMatchObject({
      action: "click",
      target: "Receive Updates",
      parameters: { desiredChecked: true },
    });
  });

  it("preserves dictated values and supports polite English requests", () => {
    expect(parse("\u5728 Customer Search \u88e1\u8f93\u5165 \u5207\u6362\u5230 Billing\u3002")).toMatchObject({
      action: "type",
      target: "Customer Search",
      value: "\u5207\u6362\u5230 Billing",
    });
    expect(parse("help me select Blue from Color")).toMatchObject({
      action: "select",
      target: "color",
      value: "Blue",
    });
  });

  it.each(["Billing.", "Activity tab", "\u63a5\u5230 Billing", "\u30b7\u30a7\u30bf\u30fc\u3001Activity"])(
    "resolves %s to a unique visible tab",
    async (raw) => {
      const intent = await normalize(raw);
      expect(intent.action).toBe("click");
      expect(["Billing", "Activity"]).toContain(intent.target?.raw);
    },
  );

  it.each([
    "Publish",
    "Hidden Section",
    "not Billing",
    "Bill",
  ])("does not infer a tab action from %s", async (raw) => {
    const intent = await normalize(raw);
    expect(intent.action).toBe("unknown");
  });

  it("does not recover high-risk tabs or negated commands", () => {
    expect(resolveDomCommandFallback("Delete Archive", page)).toBeNull();
    expect(resolveDomCommandFallback("\u4e0d\u8981 Billing", page)).toBeNull();
    expect(resolveDomCommandFallback("\u4e0d\u8981\u5230 Billing", page)).toBeNull();
  });

  it("does not resolve duplicate or disabled tabs", async () => {
    const duplicate = snapshot([el("a", "tab", "Billing"), el("b", "tab", "Billing")]);
    expect((await normalize("Billing", duplicate)).action).toBe("unknown");
    const disabled = snapshot([el("a", "tab", "Billing", { enabled: false })]);
    expect((await normalize("Billing", disabled)).action).toBe("unknown");
  });

  it("resolves field-first Chinese dictation only for an exact visible field", async () => {
    expect(await normalize("Customer Search, \u8f38\u5165, Alice Smith.")).toMatchObject({
      action: "type",
      target: { raw: "Customer Search" },
      parameters: { text: "alice smith" },
    });
    expect((await normalize("Unknown Field, \u8f93\u5165, Alice")).action).toBe("unknown");
  });

  it("retries unrecognized transcripts and accepts only explicit commands", () => {
    expect(bilingualAsrFallback.languageFor("click Billing")).toBeNull();
    expect(bilingualAsrFallback.languageFor("type hello in Customer Search")).toBeNull();
    expect(bilingualAsrFallback.languageFor("some unclear words")).toBe("zh");
    expect(bilingualAsrFallback.languageFor("some unclear words", "en")).toBeNull();
    expect(bilingualAsrFallback.languageFor("")).toBe("auto");
    expect(bilingualAsrFallback.languageFor(".", "en")).toBe("en");
    expect(bilingualAsrFallback.accept("some unclear words", "\u52fe\u9009 Receive Updates")).toBe(true);
    expect(bilingualAsrFallback.accept("some unclear words", "still unclear")).toBe(false);
    expect(bilingualAsrFallback.accept("some unclear words", "\u5e2e\u6211\u6253\u5f00\u9875\u9762\u3002")).toBe(false);
  });

  it.each(["cancel", "don't do that", "\u4e0d\u8981", "no", "stop"])(
    "does not retry cancellation or negation: %s",
    (raw) => {
      expect(bilingualAsrFallback.languageFor(raw)).toBeNull();
      expect(bilingualAsrFallback.accept(raw, "click Billing")).toBe(false);
    },
  );

  it("adds generic Chinese command vocabulary within the prompt budget", () => {
    const prompt = buildDomAsrContextPrompt(page);
    expect(prompt).toContain("\u5207\u5230");
    expect(prompt).toContain("\u52fe\u9009");
    expect(prompt).toContain("Billing");
    expect(prompt.length).toBeLessThanOrEqual(540);
    const fallback = buildBilingualFallbackPrompt(prompt, "zh");
    expect(fallback).toContain("\u52fe\u9009\u8fd9\u4e2a\u9009\u9879");
    expect(fallback).toContain("Customer Search");
    expect(buildBilingualFallbackPrompt(prompt, "en")).toBe(prompt);
    expect(buildBilingualFallbackPrompt("custom prompt", "zh")).toBe("custom prompt");
  });
});
