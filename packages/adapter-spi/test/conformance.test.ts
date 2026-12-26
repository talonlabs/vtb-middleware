import { MockBrowserAdapter } from "../src/index.ts";
import { runAdapterConformanceSuite } from "../src/conformance/suite.ts";

runAdapterConformanceSuite("mock", () => new MockBrowserAdapter());
