import { runAdapterConformanceSuite } from "@talonlabs/adapter-spi/conformance";
import { AgentBrowserAdapter } from "../src/index.ts";
import { createConformanceAgentBrowserClient } from "./fake-client.ts";

runAdapterConformanceSuite(
  "agent-browser",
  () => new AgentBrowserAdapter({ client: createConformanceAgentBrowserClient() }),
);
