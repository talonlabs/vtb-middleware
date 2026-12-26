import { describe, expect, it } from "vitest";
import { CliAgentBrowserClient } from "../src/cli-client.ts";

describe("CliAgentBrowserClient", () => {
  it("builds session-scoped JSON argv for real CLI invocation", () => {
    const client = new CliAgentBrowserClient({
      session: "sess_cli",
      endpoint: "http://127.0.0.1:9222",
      headed: true,
    });
    expect(client.buildArgv(["snapshot", "-i"])).toEqual([
      "--session",
      "sess_cli",
      "--json",
      "--cdp",
      "http://127.0.0.1:9222",
      "--headed",
      "snapshot",
      "-i",
    ]);
  });
});
