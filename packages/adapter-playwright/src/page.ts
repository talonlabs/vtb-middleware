export interface PlaywrightBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlaywrightLocatorLike {
  click(options?: { timeout?: number }): Promise<void>;
  fill(value: string, options?: { timeout?: number }): Promise<void>;
  type?(text: string, options?: { timeout?: number }): Promise<void>;
  pressSequentially?(text: string, options?: { timeout?: number }): Promise<void>;
  selectOption(
    value: string | { value?: string; label?: string },
    options?: { timeout?: number },
  ): Promise<string[]>;
  scrollIntoViewIfNeeded?(options?: { timeout?: number }): Promise<void>;
  boundingBox(): Promise<PlaywrightBoundingBox | null>;
  isVisible(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
}

export interface PlaywrightMouseLike {
  wheel(deltaX: number, deltaY: number): Promise<void>;
}

export interface PlaywrightRequestLike {
  url(): string;
  method?(): string;
  postData?(): string | null;
  headers?(): Record<string, string>;
  isNavigationRequest?(): boolean;
  resourceType?(): string;
}

export interface PlaywrightResponseLike {
  status(): number;
  headers(): Record<string, string>;
  url(): string;
}

export interface PlaywrightRouteLike {
  request(): PlaywrightRequestLike;
  continue(): Promise<void>;
  abort(errorCode?: string): Promise<void>;
  fetch?(options?: {
    maxRedirects?: number;
    url?: string;
    method?: string;
    postData?: string;
    headers?: Record<string, string>;
  }): Promise<PlaywrightResponseLike>;
  fulfill?(options: { response: PlaywrightResponseLike }): Promise<void>;
}

export interface PlaywrightPageLike {
  url(): string;
  title(): Promise<string>;
  viewportSize(): { width: number; height: number } | null;
  goto(url: string, options?: { timeout?: number; waitUntil?: string }): Promise<unknown>;
  screenshot(options?: { fullPage?: boolean; type?: "png" }): Promise<Buffer | Uint8Array>;
  evaluate<T, A = unknown>(pageFunction: ((arg: A) => T | Promise<T>) | string, arg?: A): Promise<T>;
  locator(selector: string): PlaywrightLocatorLike;
  mouse: PlaywrightMouseLike;
  route?(
    url: string,
    handler: (route: PlaywrightRouteLike) => Promise<void> | void,
  ): Promise<void>;
  unroute?(url: string): Promise<void>;
  on?(event: "popup" | "framenavigated", listener: (payload: PlaywrightPageLike) => void): void;
  off?(event: "popup" | "framenavigated", listener: (payload: PlaywrightPageLike) => void): void;
  close?(): Promise<void>;
  context?(): PlaywrightContextLike;
}

export interface PlaywrightCdpSessionLike {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  on(event: string, listener: (payload: Record<string, unknown>) => void): void;
  detach(): Promise<void>;
}

export interface PlaywrightBrowserLike {
  newBrowserCDPSession?(): Promise<PlaywrightCdpSessionLike>;
  close?(): Promise<void>;
}

export interface PlaywrightContextLike {
  pages(): PlaywrightPageLike[];
  newPage(): Promise<PlaywrightPageLike>;
  close?(): Promise<void>;
  on?(event: "page", listener: (page: PlaywrightPageLike) => void): void;
  off?(event: "page", listener: (page: PlaywrightPageLike) => void): void;
  route?(
    url: string,
    handler: (route: PlaywrightRouteLike) => Promise<void> | void,
  ): Promise<void>;
  unroute?(url: string): Promise<void>;
  newCDPSession?(page: PlaywrightPageLike): Promise<PlaywrightCdpSessionLike>;
  browser?(): PlaywrightBrowserLike | null;
}

export interface PlaywrightLaunchResult {
  page: PlaywrightPageLike;
  context?: PlaywrightContextLike;
  close?: () => Promise<void>;
}

export type PlaywrightLauncher = (options: {
  sessionId: string;
  endpoint?: string;
  headless?: boolean;
}) => Promise<PlaywrightLaunchResult>;

export function asPlaywrightPage(page: PlaywrightPageLike): PlaywrightPageLike {
  return page;
}
