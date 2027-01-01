export { PlaywrightBrowserAdapter, type PlaywrightBrowserAdapterOptions } from "./adapter.js";
export {
  asPlaywrightPage,
  type PlaywrightBrowserLike,
  type PlaywrightCdpSessionLike,
  type PlaywrightContextLike,
  type PlaywrightLaunchResult,
  type PlaywrightLauncher,
  type PlaywrightLocatorLike,
  type PlaywrightPageLike,
} from "./page.js";
export { EXTRACT_INTERACTIVE_ELEMENTS } from "./snapshot.js";

export const PACKAGE_STATUS = "implemented" as const;
export const PACKAGE_NAME = "@talonlabs/adapter-playwright" as const;
