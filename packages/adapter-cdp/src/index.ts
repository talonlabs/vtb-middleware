export {
  CdpBrowserAdapter,
  type CdpBrowserAdapterOptions,
  type CdpLauncher,
  type CdpLauncherResult,
} from "./adapter.js";
export {
  CdpPage,
  WebSocketCdpTransport,
  openCdpPage,
  resolveCdpEndpoint,
  type AttachedCdpPage,
  type CdpPageOptions,
  type OpenCdpPageOptions,
  type ResolvedCdpEndpoint,
} from "./cdp-client.js";
export {
  CdpProtocolError,
  InvalidOptionError,
  NotInteractableError,
  NotSelectElementError,
  StaleElementError,
  errorMessage,
  isDetachedCdpError,
  isInvalidOptionError,
  isNotSelectElementError,
  isStaleCdpError,
  mapAdapterErrorToAction,
  mapCdpError,
  raceAbort,
  throwIfAborted,
} from "./errors.js";
export {
  detectLocalChrome,
  findChromeExecutable,
  launchLocalChrome,
  type CdpChromiumAvailability,
  type LocalChromeLaunch,
  type LocalChromeLaunchOptions,
} from "./launcher.js";
export type {
  CdpEvent,
  CdpPageInfo,
  CdpPageLike,
  CdpScreenshotOptions,
  CdpScrollDirection,
  CdpTransport,
} from "./page.js";
export { pngSize, toBase64 } from "./png.js";
export {
  EXTRACT_INTERACTIVE_ELEMENTS_CDP,
  buildSnapshot,
  extractInteractiveElementsExpression,
  type ExtractedCdpPage,
  type ExtractedElement,
  type ResolvedCdpTarget,
} from "./snapshot.js";
export { AdapterError, isAdapterError } from "@talonlabs/adapter-spi";

export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/adapter-cdp" as const;
