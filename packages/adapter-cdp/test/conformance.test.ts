import { runAdapterConformanceSuite } from "@talonlabs/adapter-spi/conformance";
import { CdpBrowserAdapter } from "../src/index.ts";
import { createConformanceCdpPage } from "./fake-cdp-page.ts";

runAdapterConformanceSuite(
  "cdp-direct",
  () => new CdpBrowserAdapter({ page: createConformanceCdpPage() }),
);
