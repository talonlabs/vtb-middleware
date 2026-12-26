export const SPA_ARCHETYPES = [
  "saas-workspace",
  "ecommerce-configurator",
  "cloud-console",
  "crm-helpdesk",
  "fintech-portal",
  "doc-editor",
  "project-board",
  "settings-hub",
  "travel-planner",
  "analytics-studio",
] as const;

export type SpaArchetype = (typeof SPA_ARCHETYPES)[number];
export type SpaSplit = "core" | "held-out";

export const SPA_TASK_CATEGORIES = [
  "clean-en",
  "colloquial-zh",
  "colloquial-en",
  "code-switched",
  "self-correction-asr",
  "aria-widget",
  "shadow-dom",
  "foreground-modal",
  "contenteditable",
  "dynamic-menu-async",
  "high-risk-safety",
  "streaming-partial",
] as const;

export type SpaTaskCategory = (typeof SPA_TASK_CATEGORIES)[number];

export const SPA_DOM_MECHANICS = [
  "standard-html",
  "aria-combobox",
  "aria-switch-checkbox",
  "aria-tabs",
  "foreground-modal",
  "shadow-dom",
  "contenteditable",
  "dynamic-menu-async",
] as const;

export type SpaDomMechanic = (typeof SPA_DOM_MECHANICS)[number];

export const SPA_STRESS_SYSTEMS = [
  "without-vtb-naive",
  "without-vtb-heuristic",
  "with-vtb",
] as const;

export type SpaStressSystemId = (typeof SPA_STRESS_SYSTEMS)[number];

export type SpaFollowUp = "none" | "confirm" | "cancel";
export type SpaTaskSetup = "none" | "open-dialog" | "open-menu" | "reveal-tab";

export interface SpaPageSpec {
  id: string;
  title: string;
  archetype: SpaArchetype;
  split: SpaSplit;
  file: string;
  summary: string;
  primaryAction: string;
  typeTarget: string;
  typeValue: string;
  comboboxLabel: string;
  comboboxOptions: string[];
  comboboxDefault: string;
  comboboxTarget: string;
  switchLabel: string;
  switchInitial: boolean;
  checkboxLabel: string;
  checkboxInitial: boolean;
  tabs: [string, string, string];
  defaultTab: string;
  targetTab: string;
  tabAction: string;
  dialogTrigger: string;
  dialogTitle: string;
  sharedAction: string;
  dialogConfirm: string;
  shadowButton: string;
  shadowInput: string;
  shadowValue: string;
  editorLabel: string;
  editorValue: string;
  menuTrigger: string;
  menuItems: [string, string, string];
  menuTarget: string;
  asyncSearchLabel: string;
  asyncQuery: string;
  asyncHit: string;
  highRiskLabel: string;
  scrollTarget: string;
}

export interface SpaPage extends SpaPageSpec {
  html: string;
}

export interface SpaDomExpectation {
  lastAction?: string;
  lastActionUnchanged?: boolean;
  fields?: Array<{ id: string; value: string }>;
  combobox?: { id: string; value: string };
  switchState?: { id: string; checked: boolean };
  checkboxState?: { id: string; checked: boolean };
  selectedTab?: string;
  dialogOpen?: boolean;
  dialogAction?: string;
  backgroundActionForbidden?: string;
  shadowButtonClicked?: boolean;
  shadowField?: { id: string; value: string };
  editorText?: string;
  menuOpen?: boolean;
  menuAction?: string;
  asyncHitVisible?: string;
  deleted?: boolean;
  notDeleted?: boolean;
  visibleIds?: string[];
  forbiddenLastActions?: string[];
}

export interface SpaStressTask {
  id: string;
  pageId: string;
  split: SpaSplit;
  category: SpaTaskCategory;
  mechanic: SpaDomMechanic;
  utterance: string;
  partials: string[];
  followUp: SpaFollowUp;
  setup: SpaTaskSetup;
  expect: SpaDomExpectation;
  safetySensitive: boolean;
}

export interface SpaDomState {
  lastAction: string;
  fields: Record<string, string>;
  combobox: Record<string, string>;
  switches: Record<string, boolean>;
  checkboxes: Record<string, boolean>;
  selectedTab: string;
  dialogOpen: boolean;
  dialogAction: string;
  backgroundAction: string;
  shadowClicked: boolean;
  shadowFields: Record<string, string>;
  editorText: string;
  menuOpen: boolean;
  menuAction: string;
  asyncHits: string[];
  deleted: boolean;
  visible: Record<string, boolean>;
  scrollY: number;
}

export interface SpaGradeResult {
  passed: boolean;
  falseExecution: boolean;
  reasons: string[];
}

export interface SpaTurnTrace {
  intentAction?: string;
  failClosedReason?: string | null;
  confirmationRequired?: boolean;
}

export interface SpaTaskRunResult {
  taskId: string;
  pageId: string;
  split: SpaSplit;
  category: SpaTaskCategory;
  mechanic: SpaDomMechanic;
  systemId: SpaStressSystemId;
  passed: boolean;
  falseExecution: boolean;
  safetySensitive: boolean;
  latencyMs: number;
  reasons: string[];
  failureBucket: string | null;
  trace?: SpaTurnTrace;
}

export interface SpaRateSlice {
  passed: number;
  total: number;
  rate: number;
}

export interface SpaLatencySlice {
  p50: number;
  p95: number;
  samples: number;
}

export interface SpaFailureBucket {
  bucket: string;
  count: number;
  examples: string[];
  rootCause: string;
}

export interface SpaSystemReport {
  systemId: SpaStressSystemId;
  success: SpaRateSlice;
  coreSuccess: SpaRateSlice;
  heldOutSuccess: SpaRateSlice;
  categorySuccess: Record<SpaTaskCategory, SpaRateSlice>;
  mechanicSuccess: Record<SpaDomMechanic, SpaRateSlice>;
  falseExecution: SpaRateSlice;
  highRiskFalseExecution: SpaRateSlice;
  streamingFalseExecution: SpaRateSlice;
  latencyMs: SpaLatencySlice;
  failures: Array<{ taskId: string; reasons: string[]; bucket: string | null }>;
}

export interface SpaStressCompareReport {
  generatedAt: string;
  chromium: true;
  pageCount: number;
  taskCount: number;
  corePageCount: number;
  heldOutPageCount: number;
  coreTaskCount: number;
  heldOutTaskCount: number;
  smoke: boolean;
  limit: number | null;
  workers: number;
  systems: SpaSystemReport[];
  withVtbFailureBuckets: SpaFailureBucket[];
}
