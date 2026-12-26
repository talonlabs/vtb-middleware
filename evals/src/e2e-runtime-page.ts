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

export const E2E_RUNTIME_PAGE: MockPage = {
  url: "https://example.test/runtime-smoothness",
  title: "Runtime Smoothness Fixture",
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
      elementId: "el_search",
      fingerprint: "fp_search",
      role: "textbox",
      accessibleName: "Search",
      text: "",
      tagName: "input",
      attributes: { id: "search", type: "search" },
      boundingBox: { x: 24, y: 120, width: 240, height: 32 },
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
      boundingBox: { x: 24, y: 168, width: 280, height: 72 },
      value: "",
    }),
    element({
      elementId: "el_delete",
      fingerprint: "fp_delete",
      role: "button",
      accessibleName: "Delete",
      tagName: "button",
      attributes: { id: "delete" },
      boundingBox: { x: 24, y: 256, width: 96, height: 32 },
    }),
    element({
      elementId: "el_save_header",
      fingerprint: "fp_save_header",
      role: "button",
      accessibleName: "Save",
      tagName: "button",
      attributes: { id: "save-header" },
      boundingBox: { x: 24, y: 304, width: 80, height: 32 },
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

export const E2E_RUNTIME_ELEMENT_IDS = {
  submit: "el_submit",
  email: "el_email",
  search: "el_search",
  message: "el_message",
  delete: "el_delete",
  saveHeader: "el_save_header",
  saveFooter: "el_save_footer",
} as const;
