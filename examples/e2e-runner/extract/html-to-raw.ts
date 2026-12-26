import type { RawCaptureInput, RawDomNode } from "@talonlabs/dom-extractor";
import type { AppPageState } from "../app/model.ts";

function decode(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function attr(source: string, name: string): string | undefined {
  const match = new RegExp(`${name}="([^"]*)"`, "i").exec(source);
  return match?.[1] ? decode(match[1]) : undefined;
}

export function htmlToRawCapture(input: {
  html: string;
  sessionId: string;
  snapshotId: string;
  url: string;
  capturedAt?: string;
}): RawCaptureInput {
  const title = /<title>([^<]*)<\/title>/i.exec(input.html)?.[1] ?? "";
  const lang = /<html[^>]*lang="([^"]+)"/i.exec(input.html)?.[1] ?? "en";
  const nodes: RawDomNode[] = [
    {
      nodeId: "root",
      parentId: null,
      tagName: "body",
      attributes: {},
      text: "",
      boundingBox: { x: 0, y: 0, width: 1280, height: 720 },
      visible: true,
      enabled: true,
    },
  ];

  const inputPattern = /<input\b([^>]*)\/?>/gi;
  let match: RegExpExecArray | null = inputPattern.exec(input.html);
  let index = 0;
  while (match) {
    const raw = match[1] ?? "";
    const id = attr(raw, "id") ?? `input_${index}`;
    const aria = attr(raw, "aria-label") ?? attr(raw, "name") ?? id;
    const type = attr(raw, "type") ?? "text";
    nodes.push({
      nodeId: id,
      parentId: "root",
      tagName: "input",
      attributes: {
        id,
        name: attr(raw, "name") ?? id,
        type,
        "aria-label": aria,
      },
      text: attr(raw, "value") ?? "",
      boundingBox: { x: 24, y: 48 + index * 40, width: 240, height: 32 },
      visible: type !== "hidden",
      enabled: true,
    });
    index += 1;
    match = inputPattern.exec(input.html);
  }

  const buttonPattern = /<button\b([^>]*)>([^<]*)<\/button>/gi;
  match = buttonPattern.exec(input.html);
  while (match) {
    const raw = match[1] ?? "";
    const text = decode((match[2] ?? "").trim());
    const id = attr(raw, "id") ?? `button_${index}`;
    nodes.push({
      nodeId: id,
      parentId: "root",
      tagName: "button",
      attributes: { id, type: attr(raw, "type") ?? "button" },
      text,
      boundingBox: { x: 24 + (index % 4) * 150, y: 216 + Math.floor(index / 4) * 56, width: 140, height: 36 },
      visible: true,
      enabled: true,
    });
    index += 1;
    match = buttonPattern.exec(input.html);
  }

  return {
    snapshotId: input.snapshotId,
    sessionId: input.sessionId,
    url: input.url,
    title: decode(title),
    capturedAt: input.capturedAt ?? new Date().toISOString(),
    viewport: { width: 1280, height: 720 },
    pageLanguage: lang.startsWith("zh") ? "zh" : "mixed",
    domNodes: nodes,
  };
}

export function pageStateToRawCapture(
  page: AppPageState,
  sessionId: string,
  snapshotId: string,
): RawCaptureInput {
  const nodes: RawDomNode[] = [
    {
      nodeId: "root",
      parentId: null,
      tagName: "body",
      attributes: {},
      text: "",
      boundingBox: { x: 0, y: 0, width: page.viewport.width, height: page.viewport.height },
      visible: true,
      enabled: true,
    },
  ];
  for (const element of page.elements) {
    nodes.push({
      nodeId: element.attributes.id ?? element.elementId,
      parentId: "root",
      tagName: element.tagName,
      attributes: { ...element.attributes },
      text: element.role === "textbox" ? element.value : element.text,
      boundingBox: { ...element.boundingBox },
      visible: element.visible,
      enabled: element.enabled,
      focused: element.focused,
    });
  }
  return {
    snapshotId,
    sessionId,
    url: page.url,
    title: page.title,
    capturedAt: new Date().toISOString(),
    viewport: { ...page.viewport },
    pageLanguage: "mixed",
    domNodes: nodes,
  };
}
