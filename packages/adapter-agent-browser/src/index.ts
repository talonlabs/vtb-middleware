export { AgentBrowserAdapter, type AgentBrowserAdapterOptions } from "./adapter.js";
export { CliAgentBrowserClient, type CliAgentBrowserClientOptions } from "./cli-client.js";
export type {
  AgentBrowserClient,
  AgentBrowserCommandResult,
  AgentBrowserRunOptions,
} from "./client.js";

export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/adapter-agent-browser" as const;
