import {
  createOriginNavigationGuard,
  hasNavigationGuard,
  type AdapterAction,
  type AdapterActionResult,
  type AdapterCapabilities,
  type BrowserAdapter,
  type ConnectOptions,
  type ExecuteOptions,
  type SnapshotOptions,
} from "@talonlabs/adapter-spi";
import type { DOMSnapshot } from "@talonlabs/protocol";
import { assertUrlAllowed, isUrlAllowed } from "./origin.js";

export class SessionQuarantineError extends Error {
  constructor(message = "Session is quarantined because the page left the origin allowlist.") {
    super(message);
    this.name = "SessionQuarantineError";
  }
}

export class GuardedBrowserAdapter implements BrowserAdapter {
  private quarantined = false;

  constructor(
    private readonly inner: BrowserAdapter,
    private readonly allowedOrigins: readonly string[],
    private readonly headless: boolean,
  ) {}

  isQuarantined(): boolean {
    return this.quarantined;
  }

  async connect(options: ConnectOptions): Promise<void> {
    if (hasNavigationGuard(this.inner)) {
      await this.inner.setNavigationGuard(createOriginNavigationGuard(this.allowedOrigins));
    }
    await this.inner.connect({
      ...options,
      headless: this.headless,
    });
    if (hasNavigationGuard(this.inner)) {
      await this.inner.setNavigationGuard(createOriginNavigationGuard(this.allowedOrigins));
    }
  }

  async disconnect(): Promise<void> {
    if (hasNavigationGuard(this.inner)) {
      await this.inner.setNavigationGuard(null);
    }
    await this.inner.disconnect();
  }

  getCapabilities(): AdapterCapabilities {
    return this.inner.getCapabilities();
  }

  async captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot> {
    this.assertNotQuarantined();
    const snapshot = await this.inner.captureSnapshot(options);
    this.enforcePageOrigin(snapshot.url);
    return snapshot;
  }

  async executeAction(action: AdapterAction, options: ExecuteOptions): Promise<AdapterActionResult> {
    this.assertNotQuarantined();
    if (action.type === "navigate") {
      assertUrlAllowed(action.url, this.allowedOrigins);
    }
    let result: AdapterActionResult;
    try {
      result = await this.inner.executeAction(action, options);
    } catch (error) {
      await this.quarantineIfPageLeftAllowlist();
      throw error;
    }
    const url = result.postAction.url;
    if (!isUrlAllowed(url, this.allowedOrigins)) {
      this.quarantined = true;
      throw new SessionQuarantineError();
    }
    if (!result.success && isBlockedNavigationFailure(result.errorMessage)) {
      this.quarantined = true;
    }
    return result;
  }

  private async quarantineIfPageLeftAllowlist(): Promise<void> {
    try {
      const snapshot = await this.inner.captureSnapshot({ sessionId: "sess_quarantine_check" });
      if (!isUrlAllowed(snapshot.url, this.allowedOrigins)) {
        this.quarantined = true;
      }
    } catch {
      // If the inner adapter cannot snapshot, keep the original error.
    }
  }

  private enforcePageOrigin(url: string): void {
    if (!isUrlAllowed(url, this.allowedOrigins)) {
      this.quarantined = true;
      throw new SessionQuarantineError();
    }
  }

  private assertNotQuarantined(): void {
    if (this.quarantined) {
      throw new SessionQuarantineError();
    }
  }
}

function isBlockedNavigationFailure(message: string | null): boolean {
  const text = message ?? "";
  return (
    text.includes("ERR_BLOCKED_BY_CLIENT") ||
    text.includes("outside the origin allowlist") ||
    text.includes("quarantined because the page left the origin allowlist")
  );
}
