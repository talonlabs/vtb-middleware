export const ADAPTER_ACTIONS = [
  "click",
  "type",
  "select",
  "scroll",
  "navigate",
  "screenshot",
] as const;

export type AdapterActionType = (typeof ADAPTER_ACTIONS)[number];

export interface AdapterCapabilities {
  adapterId: string;
  adapterVersion: string;
  displayName: string;
  actions: AdapterActionType[];
  supportsAbort: boolean;
  supportsScreenshot: boolean;
  supportsMultipleTabs: boolean;
  supportsFrames: boolean;
  snapshotFormat: "vtb.dom.v1";
}

export function hasAction(
  capabilities: AdapterCapabilities,
  action: AdapterActionType,
): boolean {
  return capabilities.actions.includes(action);
}
