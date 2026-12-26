import type { MockElement, MockPage } from "@talonlabs/adapter-spi";

function element(
  partial: Omit<MockElement, "visible" | "enabled" | "focused" | "text"> & { text?: string },
): MockElement {
  return {
    text: partial.text ?? partial.accessibleName,
    visible: true,
    enabled: true,
    focused: false,
    ...partial,
  };
}

/**
 * Default in-memory page used by the mock adapter.
 * Includes unique controls, a high-risk Delete button, and duplicate Save labels.
 */
export const DEFAULT_SDK_PAGE: MockPage = {
  url: "https://example.test/sdk",
  title: "Voice-to-Browser SDK Fixture",
  viewport: { width: 1280, height: 720 },
  scrollX: 0,
  scrollY: 0,
  elements: [
    element({
      elementId: "el_submit",
      fingerprint: "fp_submit",
      role: "button",
      accessibleName: "Submit",
      tagName: "button",
      attributes: { id: "submit", type: "submit" },
      boundingBox: { x: 24, y: 24, width: 96, height: 32 },
    }),
    element({
      elementId: "el_email",
      fingerprint: "fp_email",
      role: "textbox",
      accessibleName: "Email",
      text: "",
      tagName: "input",
      attributes: { id: "email", type: "email" },
      boundingBox: { x: 24, y: 72, width: 240, height: 32 },
      value: "",
    }),
    element({
      elementId: "el_query",
      fingerprint: "fp_query",
      role: "textbox",
      accessibleName: "Query",
      text: "",
      tagName: "input",
      attributes: { id: "query", type: "search" },
      boundingBox: { x: 24, y: 168, width: 240, height: 32 },
      value: "",
    }),
    element({
      elementId: "el_message",
      fingerprint: "fp_message",
      role: "textbox",
      accessibleName: "Message",
      text: "",
      tagName: "textarea",
      attributes: { id: "message" },
      boundingBox: { x: 24, y: 216, width: 280, height: 72 },
      value: "",
    }),
    element({
      elementId: "el_search_button",
      fingerprint: "fp_search_button",
      role: "button",
      accessibleName: "Search",
      tagName: "button",
      attributes: { id: "search-button" },
      boundingBox: { x: 280, y: 168, width: 96, height: 32 },
    }),
    element({
      elementId: "el_country",
      fingerprint: "fp_country",
      role: "combobox",
      accessibleName: "Country",
      text: "US",
      tagName: "select",
      attributes: { id: "country" },
      boundingBox: { x: 24, y: 120, width: 240, height: 32 },
      value: "US",
      options: ["US", "CN", "DE"],
    }),
    element({
      elementId: "el_delete",
      fingerprint: "fp_delete",
      role: "button",
      accessibleName: "Delete",
      tagName: "button",
      attributes: { id: "delete" },
      boundingBox: { x: 24, y: 304, width: 96, height: 32 },
    }),
    element({
      elementId: "el_checkout",
      fingerprint: "fp_checkout",
      role: "button",
      accessibleName: "Checkout",
      tagName: "button",
      attributes: { id: "checkout" },
      boundingBox: { x: 136, y: 304, width: 112, height: 32 },
    }),
    element({
      elementId: "el_save_header",
      fingerprint: "fp_save_header",
      role: "button",
      accessibleName: "Save",
      tagName: "button",
      attributes: { id: "save-header" },
      boundingBox: { x: 24, y: 352, width: 80, height: 32 },
    }),
    element({
      elementId: "el_save_footer",
      fingerprint: "fp_save_footer",
      role: "button",
      accessibleName: "Save",
      tagName: "button",
      attributes: { id: "save-footer" },
      boundingBox: { x: 24, y: 640, width: 80, height: 32 },
    }),
  ],
};

export const DEFAULT_SDK_FINGERPRINTS = {
  submit: "fp_submit",
  email: "fp_email",
  query: "fp_query",
  message: "fp_message",
  searchButton: "fp_search_button",
  country: "fp_country",
  delete: "fp_delete",
  checkout: "fp_checkout",
  saveHeader: "fp_save_header",
  saveFooter: "fp_save_footer",
} as const;
