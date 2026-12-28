import type { MockPage } from "@talonlabs/adapter-spi";

export const MCP_LIKE_PAGE: MockPage = {
  url: "https://example.test/app",
  title: "MCP Fixture",
  viewport: { width: 1280, height: 720 },
  scrollX: 0,
  scrollY: 0,
  elements: [
    {
      elementId: "el_continue",
      fingerprint: "fp_continue",
      role: "button",
      accessibleName: "Continue",
      text: "Continue",
      tagName: "button",
      attributes: { id: "continue" },
      boundingBox: { x: 24, y: 24, width: 96, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
  ],
};
