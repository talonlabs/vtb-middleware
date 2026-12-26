import type { RawBoundingBox, RawDomNode } from "./types.js";

const ZERO_LENGTH = "\\s*0(?:\\.0+)?(?:px|em|rem|%|vh|vw)?\\s*";
const ZERO_CLIP_RECT = new RegExp(
  `^rect\\(${ZERO_LENGTH}(?:[,\\s]+${ZERO_LENGTH}){3}\\)$`,
);

function parseStyle(styleValue: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const part of styleValue.split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0) {
      continue;
    }
    const property = part.slice(0, colon).trim().toLowerCase();
    const value = part
      .slice(colon + 1)
      .trim()
      .toLowerCase()
      .replace(/\s*!important\s*$/i, "")
      .trim();
    if (property.length > 0 && value.length > 0) {
      declarations.set(property, value);
    }
  }
  return declarations;
}

function hasOffscreenCoordinates(style: Map<string, string>): boolean {
  const position = style.get("position") ?? "";
  if (position === "absolute" || position === "fixed") {
    for (const property of ["left", "top", "inset-inline-start", "inset-block-start"]) {
      const raw = style.get(property);
      if (!raw) {
        continue;
      }
      const numeric = Number.parseFloat(raw);
      if (Number.isFinite(numeric) && numeric <= -999) {
        return true;
      }
    }
  }
  const transform = style.get("transform") ?? "";
  if (/translate(?:x|y|3d)?\(\s*-\d{3,}/i.test(transform)) {
    return true;
  }
  const textIndent = style.get("text-indent");
  if (textIndent) {
    const numeric = Number.parseFloat(textIndent);
    if (Number.isFinite(numeric) && numeric <= -999) {
      return true;
    }
  }
  return false;
}

function isHiddenByStyle(styleValue: string): boolean {
  if (styleValue.trim().length === 0) {
    return false;
  }
  const style = parseStyle(styleValue);
  if (style.get("display") === "none") {
    return true;
  }
  const visibility = style.get("visibility");
  if (visibility === "hidden" || visibility === "collapse") {
    return true;
  }
  if (style.get("content-visibility") === "hidden") {
    return true;
  }
  const opacity = style.get("opacity");
  if (opacity !== undefined) {
    const numeric = Number.parseFloat(opacity);
    if (Number.isFinite(numeric) && numeric <= 0) {
      return true;
    }
  }
  const clip = style.get("clip");
  if (clip && ZERO_CLIP_RECT.test(clip.trim())) {
    return true;
  }
  const clipPath = style.get("clip-path")?.trim() ?? "";
  if (
    /^inset\(\s*100%\s*\)$/i.test(clipPath) ||
    /^circle\(\s*0(?:px)?(?:\s+at\s+[^)]+)?\)$/i.test(clipPath) ||
    /^polygon\(\s*0\s+0\s*,\s*0\s+0\s*,\s*0\s+0(?:,\s*0\s+0)?\s*\)$/i.test(clipPath)
  ) {
    return true;
  }
  const transform = style.get("transform");
  if (transform && /(?:^|[^a-z-])scale\(\s*0(?:[,\s]+0)?\s*\)/i.test(transform)) {
    return true;
  }
  if (hasOffscreenCoordinates(style)) {
    return true;
  }
  return false;
}

export function isInertNode(node: RawDomNode): boolean {
  const attributes = node.attributes ?? {};
  return attributes.inert !== undefined;
}

export function isAriaHidden(node: RawDomNode): boolean {
  return (node.attributes?.["aria-hidden"] ?? "").trim().toLowerCase() === "true";
}

export function isDisabledByAria(node: RawDomNode): boolean {
  return (node.attributes?.["aria-disabled"] ?? "").trim().toLowerCase() === "true";
}

export function isHiddenByAttributes(node: RawDomNode): boolean {
  const attributes = node.attributes ?? {};
  if (attributes.hidden !== undefined) {
    return true;
  }
  if (isAriaHidden(node)) {
    return true;
  }
  if (isInertNode(node)) {
    return true;
  }
  if ((attributes.type ?? "").trim().toLowerCase() === "hidden") {
    return true;
  }
  if (isHiddenByStyle(attributes.style ?? "")) {
    return true;
  }
  return false;
}

export function isDisabledNode(node: RawDomNode, axDisabled?: boolean): boolean {
  if (node.enabled === false || axDisabled === true) {
    return true;
  }
  const attributes = node.attributes ?? {};
  if (attributes.disabled !== undefined) {
    return true;
  }
  if (isDisabledByAria(node)) {
    return true;
  }
  if (isInertNode(node)) {
    return true;
  }
  return false;
}

export function resolveBoundingBox(node: RawDomNode): RawBoundingBox {
  const box = node.boundingBox;
  if (!box) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return {
    x: box.x,
    y: box.y,
    width: Math.max(0, box.width),
    height: Math.max(0, box.height),
  };
}

export function isOffscreenBox(box: RawBoundingBox): boolean {
  if (box.x <= -5000 || box.y <= -5000) {
    return true;
  }
  if (box.x + box.width <= -5000 || box.y + box.height <= -5000) {
    return true;
  }
  return false;
}

export function isVisibleNode(node: RawDomNode): boolean {
  if (node.visible === false) {
    return false;
  }
  if (isHiddenByAttributes(node)) {
    return false;
  }
  const box = resolveBoundingBox(node);
  if (node.boundingBox && (box.width === 0 || box.height === 0)) {
    return false;
  }
  if (node.boundingBox && isOffscreenBox(box)) {
    return false;
  }
  return true;
}
