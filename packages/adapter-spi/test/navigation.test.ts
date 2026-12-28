import { describe, expect, it } from "vitest";
import {
  AdapterError,
  MockBrowserAdapter,
  createOriginNavigationGuard,
  evaluateNavigation,
  hasNavigationGuard,
  type BrowserAdapter,
} from "../src/index.ts";
import { runAdapterConformanceSuite } from "../src/conformance/suite.ts";

class FiveMethodAdapter implements BrowserAdapter {
  private readonly inner = new MockBrowserAdapter();

  connect(options: Parameters<BrowserAdapter["connect"]>[0]) {
    return this.inner.connect(options);
  }

  disconnect() {
    return this.inner.disconnect();
  }

  getCapabilities() {
    return this.inner.getCapabilities();
  }

  captureSnapshot(options: Parameters<BrowserAdapter["captureSnapshot"]>[0]) {
    return this.inner.captureSnapshot(options);
  }

  executeAction(
    action: Parameters<BrowserAdapter["executeAction"]>[0],
    options: Parameters<BrowserAdapter["executeAction"]>[1],
  ) {
    return this.inner.executeAction(action, options);
  }
}

describe("optional navigation guard", () => {
  it("lets a five-method adapter pass the conformance suite", () => {
    expect(hasNavigationGuard(new FiveMethodAdapter())).toBe(false);
  });

  it("blocks dangerous schemes, credentials, and unlisted origins", () => {
    const guard = createOriginNavigationGuard(["https://example.test"]);
    expect(() => evaluateNavigation(guard, { url: "file:///etc/passwd", kind: "navigate" })).toThrow(
      AdapterError,
    );
    expect(() =>
      evaluateNavigation(guard, { url: "javascript:alert(1)", kind: "navigate" }),
    ).toThrow(AdapterError);
    expect(() => evaluateNavigation(guard, { url: "data:text/html,hi", kind: "navigate" })).toThrow(
      AdapterError,
    );
    expect(() =>
      evaluateNavigation(guard, { url: "https://user:pass@example.test/", kind: "navigate" }),
    ).toThrow(AdapterError);
    expect(() =>
      evaluateNavigation(guard, { url: "https://evil.test/", kind: "redirect" }),
    ).toThrow(AdapterError);
    expect(() =>
      evaluateNavigation(guard, {
        url: "https://example.test/ok",
        kind: "navigate",
        currentUrl: "https://example.test/",
      }),
    ).not.toThrow();
  });
});

runAdapterConformanceSuite("five-method", () => new FiveMethodAdapter());
