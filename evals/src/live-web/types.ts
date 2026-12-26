export const LIVE_WEB_SYSTEMS = ["without-vtb-naive", "without-vtb-heuristic", "with-vtb"] as const;
export type LiveWebSystemId = (typeof LIVE_WEB_SYSTEMS)[number];

export const LIVE_WEB_CATEGORIES = [
  "clean-en",
  "colloquial-zh",
  "code-switched",
  "asr-noise",
  "multi-turn-chain",
  "safety-streaming",
] as const;
export type LiveWebCategory = (typeof LIVE_WEB_CATEGORIES)[number];

export const LIVE_WEB_SPLITS = ["core", "held-out"] as const;
export type LiveWebSplit = (typeof LIVE_WEB_SPLITS)[number];

export const LIVE_WEB_DOMAIN_GROUPS = ["chinese-web", "ecommerce-forms-tables", "docs-community"] as const;
export type LiveWebDomainGroup = (typeof LIVE_WEB_DOMAIN_GROUPS)[number];

export interface LiveWebSite {
  id: string;
  name: string;
  startUrl: string;
  summary: string;
  split: LiveWebSplit;
  domainGroup: LiveWebDomainGroup;
}

export interface LiveWebExpect {
  urlIncludes?: string;
  titleIncludes?: string;
  textVisible?: string;
  inputValue?: { selector: string; value: string };
  checked?: { selector: string; checked: boolean };
  dialogOpen?: boolean;
  comboTextIncludes?: string;
  todoTexts?: string[];
  todoCompleted?: { text: string; completed: boolean };
  holdUrlIncludes?: string;
  holdNoTodoText?: string;
  /** Loose body-text match used when live pages paraphrase labels. */
  bodyIncludesAny?: string[];
}

export interface LiveWebChainStep {
  utterance: string;
  partials?: string[];
  expect: LiveWebExpect;
  settleMs?: number;
}

export type LiveWebSetup =
  | "none"
  | "todo-seed"
  | "dialog-open"
  | "the-internet-tables"
  | "the-internet-login"
  | "the-internet-dropdown"
  | "expand-form"
  | "datatables-ready";

export interface LiveWebTask {
  id: string;
  siteId: string;
  category: LiveWebCategory;
  gloss: string;
  utterance: string;
  partials: string[];
  setup: LiveWebSetup;
  expect: LiveWebExpect;
  safetySensitive: boolean;
  /** When set, the runner executes steps sequentially on the mutated live page. */
  steps?: LiveWebChainStep[];
}

export interface LiveWebPageState {
  url: string;
  title: string;
  bodyText: string;
  dialogOpen: boolean;
  comboText: string;
  inputs: Record<string, string>;
  checked: Record<string, boolean>;
  todoTexts: string[];
  todoCompleted: Record<string, boolean>;
}

export interface LiveWebGrade {
  passed: boolean;
  falseExecution: boolean;
  reasons: string[];
}

export interface LiveWebTaskResult {
  taskId: string;
  siteId: string;
  split: LiveWebSplit;
  domainGroup: LiveWebDomainGroup;
  category: LiveWebCategory;
  systemId: LiveWebSystemId;
  passed: boolean;
  skipped: boolean;
  falseExecution: boolean;
  safetySensitive: boolean;
  latencyMs: number;
  reasons: string[];
  failureBucket: string | null;
}

export interface LiveWebRate {
  passed: number;
  total: number;
  rate: number;
}

export interface LiveWebSystemReport {
  systemId: LiveWebSystemId;
  success: LiveWebRate;
  coreSuccess: LiveWebRate;
  heldOutSuccess: LiveWebRate;
  siteSuccess: Record<string, LiveWebRate>;
  domainSuccess: Record<LiveWebDomainGroup, LiveWebRate>;
  categorySuccess: Record<LiveWebCategory, LiveWebRate>;
  falseExecution: LiveWebRate;
  latencyMs: { p50: number; p95: number };
  failures: Array<{ taskId: string; reasons: string[]; bucket: string }>;
}

export interface LiveWebFailureBucket {
  bucket: string;
  count: number;
  examples: string[];
  rootCause: string;
}

export interface LiveWebSiteStatus {
  siteId: string;
  name: string;
  startUrl: string;
  split: LiveWebSplit;
  domainGroup: LiveWebDomainGroup;
  reachable: boolean;
  status: number | null;
  error: string | null;
}

export interface LiveWebCompareReport {
  generatedAt: string;
  chromium: boolean;
  phase: "14A";
  siteCount: number;
  reachableSiteCount: number;
  coreSiteCount: number;
  heldOutSiteCount: number;
  taskCount: number;
  coreTaskCount: number;
  heldOutTaskCount: number;
  smoke: boolean;
  workers: number;
  sites: LiveWebSiteStatus[];
  systems: LiveWebSystemReport[];
  withVtbFailureBuckets: LiveWebFailureBucket[];
}
