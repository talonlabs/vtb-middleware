import { runAdapterConformanceSuite } from "@talonlabs/adapter-spi/conformance";
import { PlaywrightBrowserAdapter } from "../src/index.ts";
import { createConformancePlaywrightPage } from "./fake-page.ts";

runAdapterConformanceSuite(
  "playwright",
  () => new PlaywrightBrowserAdapter({ page: createConformancePlaywrightPage() }),
);
