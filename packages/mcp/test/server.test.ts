import { afterEach, describe, expect, it, vi } from "vitest";
import { startTestServer, structured } from "./helpers.ts";

describe("VTB MCP server", () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      await closers.pop()?.();
    }
  });

  it("lists exactly four tools and completes navigate, observe, type, select, click, and scroll", async () => {
    const harness = await startTestServer();
    closers.push(harness.close);

    const listed = await harness.client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual([
      "vtb_act",
      "vtb_cancel",
      "vtb_observe",
      "vtb_status",
    ]);

    const navigated = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "nav-1",
          action: { type: "navigate", url: "https://example.test/next" },
        },
      }),
    );
    expect(navigated.status).toBe("executed");

    const observed = await harness.client.callTool({
      name: "vtb_observe",
      arguments: { query: "Continue" },
    });
    const observation = observed.structuredContent as { elements: Array<{ name: string }>; untrusted: boolean };
    expect(observation.untrusted).toBe(true);
    expect(observation.elements.some((element) => element.name === "Continue")).toBe(true);

    const typed = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "type-1",
          action: { type: "type", target: { name: "Email" }, text: "user@example.test" },
        },
      }),
    );
    expect(typed.status).toBe("executed");

    const selected = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "select-1",
          action: { type: "select", target: { name: "Country" }, value: "CN" },
        },
      }),
    );
    expect(selected.status).toBe("executed");

    const clicked = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "click-1",
          action: { type: "click", target: { name: "Continue" } },
        },
      }),
    );
    expect(clicked.status).toBe("executed");

    const scrolled = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "scroll-1",
          action: { type: "scroll", direction: "down", amount: 200 },
        },
      }),
    );
    expect(scrolled.status).toBe("executed");
  });

  it("rejects unknown fields and invalid actions", async () => {
    const harness = await startTestServer();
    closers.push(harness.close);

    const unknown = await harness.client.callTool({
      name: "vtb_act",
      arguments: {
        requestId: "bad-1",
        confirmed: true,
        action: { type: "click", target: { name: "Continue" } },
      },
    });
    expect(unknown.isError).toBe(true);

    const invalid = await harness.client.callTool({
      name: "vtb_act",
      arguments: {
        requestId: "bad-2",
        action: { type: "explode", target: { name: "Continue" } },
      },
    });
    expect(invalid.isError).toBe(true);
  });

  it("does not mutate the adapter during a dry run", async () => {
    const harness = await startTestServer();
    closers.push(harness.close);
    const executeSpy = vi.spyOn(harness.adapter, "executeAction");

    const preview = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "dry-1",
          dryRun: true,
          action: { type: "click", target: { name: "Continue" } },
        },
      }),
    );

    expect(preview.status).toBe("preview");
    expect(executeSpy).not.toHaveBeenCalled();
  });

  it("preserves typed text that contains punctuation or speech-like phrases", async () => {
    const harness = await startTestServer();
    closers.push(harness.close);
    const executeSpy = vi.spyOn(harness.adapter, "executeAction");
    const text = "confirm, please! click Delete now";

    const typed = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "type-exact",
          action: { type: "type", target: { name: "Search", role: "textbox" }, text },
        },
      }),
    );

    expect(typed.status).toBe("executed");
    expect(executeSpy.mock.calls[0]?.[0]).toMatchObject({ type: "type", text });
  });

  it("rejects navigation outside the origin allowlist", async () => {
    const harness = await startTestServer();
    closers.push(harness.close);
    const executeSpy = vi.spyOn(harness.adapter, "executeAction");

    const rejected = structured(
      await harness.client.callTool({
        name: "vtb_act",
        arguments: {
          requestId: "nav-bad",
          action: { type: "navigate", url: "https://evil.test/" },
        },
      }),
    );

    expect(rejected.status).toBe("rejected");
    expect(executeSpy).not.toHaveBeenCalled();
  });
});
