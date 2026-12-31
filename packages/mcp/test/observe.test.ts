import { describe, expect, it } from "vitest";
import { MockBrowserAdapter, type MockElement, type MockPage } from "@talonlabs/adapter-spi";
import { SCHEMA_VERSION, type DOMSnapshot, type InteractiveElement } from "@talonlabs/protocol";
import { ImmediateDeclineApprovalProvider } from "../src/approval.ts";
import { buildObservation } from "../src/observe.ts";
import { VtbMcpSession } from "../src/session.ts";
import { ALLOWED_ORIGIN } from "./helpers.ts";

const CAPABILITIES = {
  adapterId: "mock",
  adapterVersion: "0.3.0",
  displayName: "In-memory Mock Browser",
  actions: ["click", "type", "select", "scroll", "navigate", "screenshot"],
  supportsAbort: true,
  supportsScreenshot: true,
  supportsMultipleTabs: false,
  supportsFrames: false,
  snapshotFormat: "vtb.dom.v1" as const,
};

function interactive(
  index: number,
  overrides: Partial<InteractiveElement> = {},
): InteractiveElement {
  const name = overrides.accessibleName ?? `Item ${index}`;
  return {
    elementId: `el_${index}`,
    fingerprint: `fp_${index}`,
    role: "button",
    accessibleName: name,
    text: name,
    tagName: "button",
    attributes: { id: `item-${index}` },
    boundingBox: { x: 8, y: 8 + (index % 20) * 4, width: 80, height: 24 },
    visible: true,
    enabled: true,
    focused: false,
    duplicateName: {
      ambiguous: false,
      duplicateCount: 1,
      sharedAccessibleName: null,
      disambiguationKeys: [],
    },
    ...overrides,
  };
}

function snapshotOf(elements: InteractiveElement[], snapshotId = "snap_observe_1"): DOMSnapshot {
  return {
    schemaVersion: SCHEMA_VERSION,
    snapshotId,
    sessionId: "sess_observe",
    url: "https://example.test/observe",
    title: "Observe Fixture",
    capturedAt: "2026-12-28T00:00:00.000Z",
    viewport: { width: 1280, height: 720 },
    elements,
  };
}

function mockButton(index: number, extras: Partial<MockElement> = {}): MockElement {
  const name = extras.accessibleName ?? `Item ${index}`;
  return {
    elementId: `el_${index}`,
    fingerprint: `fp_${index}`,
    role: extras.role ?? "button",
    accessibleName: name,
    text: extras.text ?? name,
    tagName: extras.tagName ?? "button",
    attributes: extras.attributes ?? { id: `item-${index}` },
    boundingBox: extras.boundingBox ?? { x: 8, y: 8 + (index % 20) * 4, width: 80, height: 24 },
    visible: extras.visible ?? true,
    enabled: extras.enabled ?? true,
    focused: false,
  };
}

function thousandPage(): MockPage {
  return {
    url: "https://example.test/observe",
    title: "Thousand Controls",
    viewport: { width: 1280, height: 720 },
    scrollX: 0,
    scrollY: 0,
    elements: Array.from({ length: 1000 }, (_, index) => mockButton(index + 1)),
  };
}

describe("compact observation filtering and pagination", () => {
  it("returns at most 50 elements and 12000 bytes for a 1000-element page", () => {
    const observation = buildObservation({
      snapshot: snapshotOf(Array.from({ length: 1000 }, (_, index) => interactive(index + 1))),
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { limit: 50 },
    });

    expect(observation.elements.length).toBeLessThanOrEqual(50);
    expect(Buffer.byteLength(JSON.stringify(observation), "utf8")).toBeLessThanOrEqual(12_000);
    expect(observation.truncated).toBe(true);
    expect(observation.nextCursor).toEqual(expect.any(String));
  });

  it("keeps pagination cursors deterministic and stable within the same snapshot", () => {
    const snapshot = snapshotOf(Array.from({ length: 80 }, (_, index) => interactive(index + 1)));
    const first = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { limit: 20 },
    });
    const again = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { limit: 20 },
    });

    expect(first.nextCursor).toBe(again.nextCursor);
    expect(first.elements.map((element) => element.name)).toEqual(again.elements.map((element) => element.name));

    const second = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { limit: 20, cursor: first.nextCursor },
    });
    const secondAgain = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { limit: 20, cursor: first.nextCursor },
    });

    expect(second.elements.map((element) => element.name)).toEqual(
      secondAgain.elements.map((element) => element.name),
    );
    expect(second.elements[0]?.name).toBe("Item 21");
    expect(second.snapshotId).toBe(snapshot.snapshotId);
  });

  it("filters by role, text, and viewport", () => {
    const snapshot = snapshotOf([
      interactive(1, { accessibleName: "Save", role: "button", text: "Save" }),
      interactive(2, {
        accessibleName: "Search",
        role: "textbox",
        text: "",
        tagName: "input",
      }),
      interactive(3, {
        accessibleName: "Hidden Save",
        role: "button",
        text: "Hidden Save",
        boundingBox: { x: 8, y: 2400, width: 80, height: 24 },
      }),
    ]);

    const byRole = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { role: "textbox" },
    });
    expect(byRole.elements.map((element) => element.name)).toEqual(["Search"]);

    const byText = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { query: "save" },
    });
    expect(byText.elements.map((element) => element.name)).toEqual(["Save", "Hidden Save"]);

    const byViewport = buildObservation({
      snapshot,
      capabilities: CAPABILITIES,
      sessionState: "idle",
      query: { viewport: true },
    });
    expect(byViewport.elements.map((element) => element.name)).toEqual(["Save", "Search"]);
  });

  it("rejects a cursor after the page or snapshot changes", async () => {
    const adapter = new MockBrowserAdapter({ page: thousandPage() });
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
    });

    const first = await session.observe({ limit: 20 });
    expect("elements" in first).toBe(true);
    if (!("elements" in first) || !first.nextCursor) {
      throw new Error("expected a paginated observation");
    }

    const continued = await session.observe({ limit: 20, cursor: first.nextCursor });
    expect("elements" in continued).toBe(true);
    if (!("elements" in continued)) {
      throw new Error("expected the next page from the same snapshot");
    }
    expect(continued.snapshotId).toBe(first.snapshotId);
    expect(continued.elements[0]?.name).toBe("Item 21");

    adapter.replacePage({
      ...thousandPage(),
      title: "Changed Controls",
      elements: Array.from({ length: 1000 }, (_, index) => mockButton(index + 1, { accessibleName: `Changed ${index + 1}` })),
    });

    const stale = await session.observe({ limit: 20, cursor: first.nextCursor });
    expect(stale).toMatchObject({ status: "error", reason: "INVALID_CURSOR" });
    await session.close();
  });

  it("rejects a cursor when the filter changes", async () => {
    const adapter = new MockBrowserAdapter({ page: thousandPage() });
    const session = new VtbMcpSession({
      adapter,
      allowedOrigins: [ALLOWED_ORIGIN],
      approval: new ImmediateDeclineApprovalProvider(),
    });

    const first = await session.observe({ limit: 20, role: "button" });
    if (!("elements" in first) || !first.nextCursor) {
      throw new Error("expected a paginated observation");
    }

    const mismatched = await session.observe({
      limit: 20,
      role: "textbox",
      cursor: first.nextCursor,
    });
    expect(mismatched).toMatchObject({ status: "error", reason: "INVALID_CURSOR" });
    await session.close();
  });
});
