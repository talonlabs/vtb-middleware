import type { NavigationGuard } from "@talonlabs/adapter-spi";
import type { ExtractedCdpPage } from "./snapshot.js";

export interface CdpEvent {
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
}

export interface CdpTransport {
  send(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
  ): Promise<Record<string, unknown>>;
  onEvent(listener: (event: CdpEvent) => void): () => void;
  close(): Promise<void>;
}

export interface CdpPageInfo {
  url: string;
  title: string;
  viewport: { width: number; height: number };
}

export interface CdpScreenshotOptions {
  fullPage?: boolean;
}

export type CdpScrollDirection = "up" | "down" | "left" | "right";

export interface CdpPageLike {
  extractInteractiveElements(options: { includeHidden: boolean }): Promise<ExtractedCdpPage>;
  click(handleId: string, signal?: AbortSignal): Promise<void>;
  typeText(
    handleId: string,
    text: string,
    clear: boolean,
    signal?: AbortSignal,
  ): Promise<void>;
  selectNative(handleId: string, value: string, signal?: AbortSignal): Promise<void>;
  focus(handleId: string, signal?: AbortSignal): Promise<void>;
  scrollIntoView(handleId: string, signal?: AbortSignal): Promise<void>;
  scroll(direction: CdpScrollDirection, amount: number, signal?: AbortSignal): Promise<void>;
  navigate(url: string, signal?: AbortSignal): Promise<void>;
  pageInfo(signal?: AbortSignal): Promise<CdpPageInfo>;
  screenshot(options?: CdpScreenshotOptions, signal?: AbortSignal): Promise<Uint8Array>;
  close?(): Promise<void>;
  installNavigationGuard?(guard: NavigationGuard | null): Promise<void>;
}
