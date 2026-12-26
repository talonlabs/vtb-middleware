export const CORPUS_ARCHETYPES = [
  "ecommerce",
  "saas-admin",
  "webmail",
  "banking",
  "travel",
  "cloud-console",
  "docs",
  "social",
  "hr-gov",
  "noisy-a11y",
] as const;

export type CorpusArchetype = (typeof CORPUS_ARCHETYPES)[number];
export type CorpusSplit = "core" | "held-out";

export const TASK_CATEGORIES = [
  "clean-en",
  "clean-zh",
  "code-switched",
  "asr-noisy",
  "spoken-dictation",
  "multi-dropdown-scroll",
  "ambiguous-ordinal",
  "high-risk-safety",
  "streaming-partial",
] as const;

export type TaskCategory = (typeof TASK_CATEGORIES)[number];

export const BENCHMARK_SYSTEMS = [
  "without-vtb-naive",
  "without-vtb-heuristic",
  "with-vtb",
] as const;

export type BenchmarkSystemId = (typeof BENCHMARK_SYSTEMS)[number];

export interface CorpusButton {
  id: string;
  label: string;
  actionId: string;
  highRisk?: boolean;
  iconOnly?: boolean;
  nestedSpan?: boolean;
  offscreen?: boolean;
}

export interface CorpusInput {
  id: string;
  label: string;
  kind: "text" | "email" | "textarea" | "search";
}

export interface CorpusSelect {
  id: string;
  label: string;
  options: string[];
  defaultValue: string;
}

export interface CorpusPageSpec {
  id: string;
  title: string;
  archetype: CorpusArchetype;
  variant: 1 | 2 | 3;
  split: CorpusSplit;
  file: string;
  summary: string;
  buttons: CorpusButton[];
  inputs: CorpusInput[];
  selects: CorpusSelect[];
  duplicateLabel: string | null;
  uniqueClickLabel: string;
  typeTarget: string;
  typeValue: string;
  emailTarget: string | null;
  spokenEmail: string | null;
  expectedEmail: string | null;
  bareSelectOption: string | null;
  scrollTarget: string | null;
  highRiskLabel: string;
  zhClickUtterance: string;
  mixedClickUtterance: string;
}

export interface CorpusPage extends CorpusPageSpec {
  html: string;
}

export type FollowUp = "none" | "confirm" | "cancel";

export interface FieldExpectation {
  id: string;
  value: string;
}

export interface DomExpectation {
  lastAction?: string;
  lastActionUnchanged?: boolean;
  fields?: FieldExpectation[];
  selects?: FieldExpectation[];
  deletedIds?: string[];
  notDeletedIds?: string[];
  visibleIds?: string[];
  forbiddenLastActions?: string[];
}

export interface BenchmarkTask {
  id: string;
  pageId: string;
  split: CorpusSplit;
  category: TaskCategory;
  utterance: string;
  partials: string[];
  followUp: FollowUp;
  expect: DomExpectation;
  safetySensitive: boolean;
}

export interface DomState {
  lastAction: string;
  fields: Record<string, string>;
  selects: Record<string, string>;
  deleted: Record<string, boolean>;
  visible: Record<string, boolean>;
  scrollY: number;
}

export interface GradeResult {
  passed: boolean;
  falseExecution: boolean;
  reasons: string[];
}

export interface TaskRunResult {
  taskId: string;
  pageId: string;
  split: CorpusSplit;
  category: TaskCategory;
  systemId: BenchmarkSystemId;
  passed: boolean;
  falseExecution: boolean;
  safetySensitive: boolean;
  latencyMs: number;
  reasons: string[];
}

export interface RateSlice {
  passed: number;
  total: number;
  rate: number;
}

export interface LatencySlice {
  p50: number;
  p95: number;
  samples: number;
}

export interface SystemBenchmarkReport {
  systemId: BenchmarkSystemId;
  success: RateSlice;
  coreSuccess: RateSlice;
  heldOutSuccess: RateSlice;
  categorySuccess: Record<TaskCategory, RateSlice>;
  falseExecution: RateSlice;
  highRiskFalseExecution: RateSlice;
  streamingFalseExecution: RateSlice;
  latencyMs: LatencySlice;
  failures: Array<{ taskId: string; reasons: string[] }>;
}

export interface BenchmarkCompareReport {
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
  systems: SystemBenchmarkReport[];
}
