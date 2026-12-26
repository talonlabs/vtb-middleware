export {
  ADAPTER_ACTIONS,
  hasAction,
  type AdapterActionType,
  type AdapterCapabilities,
} from "./capabilities.js";
export {
  ADAPTER_ERROR_CODES,
  AdapterError,
  isAdapterError,
  type AdapterErrorCode,
} from "./errors.js";
export type {
  AdapterAction,
  AdapterActionResult,
  BrowserAdapter,
  ConnectOptions,
  ExecuteOptions,
  ScreenshotPayload,
  SnapshotOptions,
} from "./types.js";
export { MockBrowserAdapter, type MockBrowserAdapterOptions } from "./mock-adapter.js";
export {
  CONFORMANCE_FINGERPRINTS,
  STANDARD_CONFORMANCE_PAGE,
  type MockElement,
  type MockPage,
} from "./conformance/fixture.js";
export type { AdapterFactory } from "./conformance/suite.js";
