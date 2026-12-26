export interface AgentBrowserRunOptions {
  signal?: AbortSignal;
  session?: string;
  timeoutMs?: number;
}

export interface AgentBrowserCommandResult {
  success: boolean;
  data?: unknown;
  error?: string;
  code?: string;
}

export interface AgentBrowserClient {
  run(args: string[], options?: AgentBrowserRunOptions): Promise<AgentBrowserCommandResult>;
  close?(): Promise<void>;
}
