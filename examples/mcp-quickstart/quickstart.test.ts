import { describe, expect, it } from "vitest";
import { findChromeExecutable } from "@talonlabs/adapter-cdp";
import { parseQuickstartMode, runMcpQuickstart } from "./index.ts";

const chromeExecutable = await findChromeExecutable();

describe("MCP quickstart", () => {
  it("parses demo and adapter flags", () => {
    expect(parseQuickstartMode([])).toBe("auto");
    expect(parseQuickstartMode(["--demo"])).toBe("demo");
    expect(parseQuickstartMode(["--adapter=cdp"])).toBe("cdp");
    expect(parseQuickstartMode(["--adapter", "playwright"])).toBe("playwright");
  });

  it("runs the offline stdio smoke path against talon-mcp --demo", async () => {
    const result = await runMcpQuickstart("demo");
    expect(result.mode).toBe("demo");
    expect(result.tools).toEqual(["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"]);
    expect(result.navigated).toBe("skipped");
    expect(result.observed).toBe(true);
    expect(result.typed).toBe("executed");
    expect(result.clicked).toBe("executed");
    expect(result.fixtureStatus).toBe("demo");
  });

  it.skipIf(!chromeExecutable)("drives the local HTML fixture in Chrome when CDP is available", async () => {
    const result = await runMcpQuickstart("cdp");
    expect(result.mode).toBe("cdp");
    expect(result.tools).toEqual(["vtb_act", "vtb_cancel", "vtb_observe", "vtb_status"]);
    expect(result.navigated).toBe("executed");
    expect(result.observed).toBe(true);
    expect(result.typed).toBe("executed");
    expect(result.clicked).toBe("executed");
    expect(result.fixtureStatus).toBe("continued");
  });
});
