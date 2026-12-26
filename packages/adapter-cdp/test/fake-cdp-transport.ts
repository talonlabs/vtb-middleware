import type { CdpEvent, CdpTransport } from "../src/page.js";

export interface SentCdpCommand {
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

type CdpHandler = (
  params: Record<string, unknown>,
  sessionId?: string,
) => Record<string, unknown> | Promise<Record<string, unknown>>;

export class FakeCdpTransport implements CdpTransport {
  readonly sent: SentCdpCommand[] = [];
  readonly handlers = new Map<string, CdpHandler>();
  closed = false;
  private readonly listeners = new Set<(event: CdpEvent) => void>();

  async send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<Record<string, unknown>> {
    this.sent.push({
      method,
      params,
      ...(sessionId ? { sessionId } : {}),
    });
    const handler = this.handlers.get(method);
    if (handler) {
      return await handler(params, sessionId);
    }
    switch (method) {
      case "Target.getTargets":
        return { targetInfos: [] };
      case "Target.createTarget":
        return { targetId: "target_1" };
      case "Target.attachToTarget":
        return { sessionId: "session_1" };
      case "Target.closeTarget":
        return { success: true };
      case "Page.navigate":
        this.emit({
          method: "Page.loadEventFired",
          params: {},
          ...(sessionId ? { sessionId } : {}),
        });
        return { frameId: "frame_1" };
      default:
        return {};
    }
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: CdpEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.listeners.clear();
  }
}
