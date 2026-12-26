import type { BoundingBox, DOMSnapshot, Locale } from "@talonlabs/protocol";

export type PageLanguage = NonNullable<DOMSnapshot["pageLanguage"]>;

export interface RawBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RawDomNode {
  nodeId: string;
  parentId?: string | null;
  tagName: string;
  attributes?: Record<string, string>;
  text?: string;
  boundingBox?: RawBoundingBox;
  visible?: boolean;
  enabled?: boolean;
  focused?: boolean;
  childIds?: string[];
}

export interface RawAxNode {
  nodeId: string;
  backendDomNodeId?: string;
  parentId?: string | null;
  role: string;
  name?: string;
  description?: string;
  value?: string;
  ignored?: boolean;
  properties?: Record<string, string | number | boolean>;
  childIds?: string[];
}

export interface RawCaptureInput {
  snapshotId: string;
  sessionId: string;
  url: string;
  title: string;
  capturedAt: string;
  viewport: {
    width: number;
    height: number;
  };
  pageLanguage?: PageLanguage;
  localeHint?: Locale;
  domNodes: RawDomNode[];
  axNodes?: RawAxNode[];
}

export interface ExtractionOptions {
  includeDisabled?: boolean;
  includeInvisible?: boolean;
}

export type { BoundingBox, DOMSnapshot };
