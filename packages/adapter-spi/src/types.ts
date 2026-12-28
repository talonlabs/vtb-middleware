import type { ActionResult, DOMSnapshot } from "@talonlabs/protocol";
import type { AdapterCapabilities } from "./capabilities.js";
import type { NavigationGuard } from "./navigation.js";

export interface ConnectOptions {
  sessionId: string;
  endpoint?: string;
  headless?: boolean;
}

export interface SnapshotOptions {
  sessionId: string;
  includeHidden?: boolean;
}

export interface ExecuteOptions {
  sessionId: string;
  intentId: string;
  actionId: string;
  signal?: AbortSignal;
}

export type AdapterAction =
  | { type: "click"; fingerprint: string }
  | { type: "type"; fingerprint: string; text: string; clear?: boolean }
  | { type: "select"; fingerprint: string; value: string }
  | {
      type: "scroll";
      direction: "up" | "down" | "left" | "right";
      amount?: number;
      fingerprint?: string;
    }
  | { type: "navigate"; url: string }
  | { type: "screenshot"; fullPage?: boolean };

export interface ScreenshotPayload {
  mimeType: "image/png";
  base64: string;
  width: number;
  height: number;
}

export interface AdapterActionResult extends ActionResult {
  screenshot?: ScreenshotPayload;
}

export interface BrowserAdapter {
  connect(options: ConnectOptions): Promise<void>;
  disconnect(): Promise<void>;
  getCapabilities(): AdapterCapabilities;
  captureSnapshot(options: SnapshotOptions): Promise<DOMSnapshot>;
  executeAction(action: AdapterAction, options: ExecuteOptions): Promise<AdapterActionResult>;
  /**
   * Optional navigation guard. Custom adapters that implement only the original
   * five methods remain valid BrowserAdapter implementations.
   */
  setNavigationGuard?(guard: NavigationGuard | null): void | Promise<void>;
}
