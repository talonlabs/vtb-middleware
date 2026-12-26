export interface MockElement {
  elementId: string;
  fingerprint: string;
  role: string;
  accessibleName: string;
  text: string;
  tagName: string;
  attributes: Record<string, string>;
  boundingBox: { x: number; y: number; width: number; height: number };
  visible: boolean;
  enabled: boolean;
  focused: boolean;
  value?: string;
  options?: string[];
}

export interface MockPage {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  scrollX: number;
  scrollY: number;
  elements: MockElement[];
}

export const STANDARD_CONFORMANCE_PAGE: MockPage = {
  url: "https://example.test/conformance",
  title: "Conformance Fixture",
  viewport: { width: 1280, height: 720 },
  scrollX: 0,
  scrollY: 0,
  elements: [
    {
      elementId: "el_submit",
      fingerprint: "fp_submit",
      role: "button",
      accessibleName: "Submit",
      text: "Submit",
      tagName: "button",
      attributes: { id: "submit", type: "submit" },
      boundingBox: { x: 24, y: 24, width: 96, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
    {
      elementId: "el_email",
      fingerprint: "fp_email",
      role: "textbox",
      accessibleName: "Email",
      text: "",
      tagName: "input",
      attributes: { id: "email", type: "email" },
      boundingBox: { x: 24, y: 72, width: 240, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
      value: "",
    },
    {
      elementId: "el_country",
      fingerprint: "fp_country",
      role: "combobox",
      accessibleName: "Country",
      text: "United States",
      tagName: "select",
      attributes: { id: "country" },
      boundingBox: { x: 24, y: 120, width: 240, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
      value: "US",
      options: ["US", "CN", "DE"],
    },
    {
      elementId: "el_save_header",
      fingerprint: "fp_save_header",
      role: "button",
      accessibleName: "Save",
      text: "Save",
      tagName: "button",
      attributes: { id: "save-header" },
      boundingBox: { x: 24, y: 168, width: 80, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
    {
      elementId: "el_save_footer",
      fingerprint: "fp_save_footer",
      role: "button",
      accessibleName: "Save",
      text: "Save",
      tagName: "button",
      attributes: { id: "save-footer" },
      boundingBox: { x: 24, y: 640, width: 80, height: 32 },
      visible: true,
      enabled: true,
      focused: false,
    },
  ],
};

export const CONFORMANCE_FINGERPRINTS = {
  submit: "fp_submit",
  email: "fp_email",
  country: "fp_country",
  saveHeader: "fp_save_header",
  saveFooter: "fp_save_footer",
} as const;
