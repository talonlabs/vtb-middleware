import type { RawAxNode, RawCaptureInput, RawDomNode } from "../src/types.ts";

export const TIMESTAMP = "2026-12-24T12:00:00.000Z";

export function capture(overrides: Partial<RawCaptureInput> = {}): RawCaptureInput {
  return {
    snapshotId: "snap_1",
    sessionId: "sess_1",
    url: "https://example.test/form",
    title: "Example Form",
    capturedAt: TIMESTAMP,
    viewport: { width: 1280, height: 720 },
    pageLanguage: "en",
    domNodes: [],
    axNodes: [],
    ...overrides,
  };
}

export function buttonNode(
  nodeId: string,
  name: string,
  extras: Partial<RawDomNode> = {},
): RawDomNode {
  return {
    nodeId,
    parentId: extras.parentId ?? "root",
    tagName: extras.tagName ?? "button",
    boundingBox: extras.boundingBox ?? { x: 10, y: 20, width: 80, height: 32 },
    visible: extras.visible ?? true,
    enabled: extras.enabled ?? true,
    focused: extras.focused ?? false,
    ...extras,
    attributes: { id: extras.attributes?.id ?? nodeId, ...(extras.attributes ?? {}) },
    text: extras.text ?? name,
  };
}

export function axFor(node: RawDomNode, role = "button"): RawAxNode {
  return {
    nodeId: `ax_${node.nodeId}`,
    backendDomNodeId: node.nodeId,
    role,
    name: node.text ?? node.attributes?.["aria-label"] ?? "",
    ignored: false,
  };
}

export function syntheticTree(nodeCount: number): RawCaptureInput {
  const domNodes: RawDomNode[] = [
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
  const axNodes: RawAxNode[] = [
    {
      nodeId: "ax_root",
      backendDomNodeId: "root",
      role: "generic",
      name: "",
      ignored: false,
    },
  ];

  for (let index = 0; index < nodeCount; index += 1) {
    const interactive = index % 4 === 0;
    const nodeId = `n_${index}`;
    const name = interactive ? `Action ${index}` : `Label ${index}`;
    const node: RawDomNode = {
      nodeId,
      parentId: "root",
      tagName: interactive ? "button" : "div",
      attributes: interactive ? { id: nodeId } : {},
      text: name,
      boundingBox: {
        x: (index % 20) * 40,
        y: Math.floor(index / 20) * 24,
        width: interactive ? 72 : 36,
        height: 20,
      },
      visible: index % 17 !== 0,
      enabled: index % 19 !== 0,
    };
    if (!interactive && index % 11 === 0) {
      node.visible = false;
    }
    domNodes.push(node);
    axNodes.push({
      nodeId: `ax_${nodeId}`,
      backendDomNodeId: nodeId,
      role: interactive ? "button" : "generic",
      name,
      ignored: !interactive && index % 13 === 0,
    });
  }

  return capture({
    snapshotId: "snap_large",
    title: "Large synthetic tree",
    url: "https://example.test/large",
    domNodes,
    axNodes,
  });
}
