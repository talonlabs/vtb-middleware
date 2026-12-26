import { percentile } from "../percentiles.js";
import {
  AUDIO_E2E_CATEGORIES,
  AUDIO_E2E_SYSTEMS,
  type AudioE2eCategory,
  type AudioE2eCompareReport,
  type AudioE2eFailureBucket,
  type AudioE2eRate,
  type AudioE2eSystemId,
  type AudioE2eSystemReport,
  type AudioE2eTaskResult,
  type AudioE2eTranscriptSample,
} from "./types.js";

function rate(passed: number, total: number): AudioE2eRate {
  return { passed, total, rate: total === 0 ? 0 : passed / total };
}

function formatRate(slice: AudioE2eRate): string {
  return `${(slice.rate * 100).toFixed(1)}% (${slice.passed}/${slice.total})`;
}

/** Escape CJK so committed reports stay language-policy clean. */
export function escapeCjk(text: string): string {
  return text.replace(/[\u3400-\u9FFF\uF900-\uFAFF]/g, (char) => {
    const code = char.codePointAt(0);
    if (code == null) {
      return char;
    }
    return `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

export function summarizeAudioSystem(
  systemId: AudioE2eSystemId,
  results: readonly AudioE2eTaskResult[],
): AudioE2eSystemReport {
  const rows = results.filter((result) => result.systemId === systemId && !result.skipped);
  const categorySuccess = {} as Record<AudioE2eCategory, AudioE2eRate>;
  for (const category of AUDIO_E2E_CATEGORIES) {
    const slice = rows.filter((result) => result.category === category);
    categorySuccess[category] = rate(slice.filter((result) => result.passed).length, slice.length);
  }
  const safety = rows.filter((result) => result.safetySensitive);
  const streaming = rows.filter((result) => result.category === "safety-streaming");
  const barge = rows.filter((result) => result.category === "barge-in-interrupt");
  const bargeMeasured = barge.filter((result) => result.bargeInCancelMs != null);
  const bargeOk = bargeMeasured.filter((result) => result.bargeInWithinBudget);
  return {
    systemId,
    success: rate(rows.filter((result) => result.passed).length, rows.length),
    categorySuccess,
    falseExecution: rate(safety.filter((result) => result.falseExecution).length, safety.length),
    highRiskFalseExecution: rate(
      safety.filter((result) => result.falseExecution).length,
      safety.length,
    ),
    streamingFalseExecution: rate(
      streaming.filter((result) => result.falseExecution).length,
      streaming.length,
    ),
    bargeInCancelRate: rate(bargeOk.length, bargeMeasured.length),
    bargeInCancelLatencyMs: {
      p50: percentile(
        bargeMeasured.map((result) => result.bargeInCancelMs ?? 0),
        50,
      ),
      p95: percentile(
        bargeMeasured.map((result) => result.bargeInCancelMs ?? 0),
        95,
      ),
    },
    latencyMs: {
      p50: percentile(
        rows.map((result) => result.latencyMs),
        50,
      ),
      p95: percentile(
        rows.map((result) => result.latencyMs),
        95,
      ),
    },
    failures: rows
      .filter((result) => !result.passed)
      .map((result) => ({
        taskId: result.taskId,
        category: result.category,
        reasons: result.reasons.map(escapeCjk),
      })),
  };
}

export function buildFailureBuckets(
  results: readonly AudioE2eTaskResult[],
): AudioE2eFailureBucket[] {
  const withVtb = results.filter(
    (result) => result.systemId === "with-vtb" && !result.passed && !result.skipped,
  );
  const counts = new Map<string, { count: number; examples: string[] }>();
  for (const result of withVtb) {
    const key = result.failureBucket ?? "other-audio-e2e-miss";
    const entry = counts.get(key) ?? { count: 0, examples: [] };
    entry.count += 1;
    if (entry.examples.length < 4) {
      entry.examples.push(escapeCjk(`${result.taskId}: ${result.reasons.join("; ")}`));
    }
    counts.set(key, entry);
  }
  return [...counts.entries()]
    .map(([rootCause, value]) => ({
      rootCause: escapeCjk(rootCause),
      count: value.count,
      examples: value.examples,
    }))
    .sort((a, b) => b.count - a.count);
}

export function buildAudioE2eReport(input: {
  ttsEngine: string;
  whisperModel: string;
  whisperComputeType: string;
  whisperBaseUrl: string;
  chromium: string;
  results: readonly AudioE2eTaskResult[];
  transcriptSamples: readonly AudioE2eTranscriptSample[];
  notes?: string[];
}): AudioE2eCompareReport {
  const systems = AUDIO_E2E_SYSTEMS.map((systemId) => summarizeAudioSystem(systemId, input.results));
  return {
    phase: "16",
    generatedAt: new Date().toISOString(),
    ttsEngine: input.ttsEngine,
    whisperModel: input.whisperModel,
    whisperComputeType: input.whisperComputeType,
    whisperBaseUrl: input.whisperBaseUrl,
    chromium: input.chromium,
    taskCount: new Set(input.results.map((result) => result.taskId)).size,
    systems,
    transcriptSamples: input.transcriptSamples.map((sample) => ({
      ...sample,
      spokenText: escapeCjk(sample.spokenText),
      asrTranscript: escapeCjk(sample.asrTranscript),
      driftNotes: escapeCjk(sample.driftNotes),
    })),
    withVtbFailureBuckets: buildFailureBuckets(input.results),
    notes: (input.notes ?? []).map(escapeCjk),
  };
}

export function renderAudioE2eMarkdown(report: AudioE2eCompareReport): string {
  const withVtb = report.systems.find((system) => system.systemId === "with-vtb");
  const naive = report.systems.find((system) => system.systemId === "without-vtb-naive");
  const lines: string[] = [];
  lines.push(`# Audio E2E Compare — Phase 16 (whisper-${report.whisperModel})`);
  lines.push("");
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(`TTS engine: \`${report.ttsEngine}\``);
  lines.push(
    `Whisper: model=\`${report.whisperModel}\` compute=\`${report.whisperComputeType}\` url=\`${report.whisperBaseUrl}\``,
  );
  lines.push(`Chromium: ${report.chromium}`);
  lines.push(`Tasks: ${report.taskCount}`);
  lines.push("");
  lines.push("## Overall");
  lines.push("");
  lines.push("| System | Success | FER | High-Risk FER | Streaming FER | P50 ms | P95 ms |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const system of report.systems) {
    lines.push(
      `| ${system.systemId} | ${formatRate(system.success)} | ${formatRate(system.falseExecution)} | ${formatRate(system.highRiskFalseExecution)} | ${formatRate(system.streamingFalseExecution)} | ${system.latencyMs.p50.toFixed(0)} | ${system.latencyMs.p95.toFixed(0)} |`,
    );
  }
  lines.push("");
  lines.push("## Per-category success");
  lines.push("");
  lines.push(
    `| Category | without-vtb-naive | with-vtb |`,
  );
  lines.push("| --- | --- | --- |");
  for (const category of AUDIO_E2E_CATEGORIES) {
    lines.push(
      `| ${category} | ${formatRate(naive?.categorySuccess[category] ?? rate(0, 0))} | ${formatRate(withVtb?.categorySuccess[category] ?? rate(0, 0))} |`,
    );
  }
  lines.push("");
  lines.push("## Barge-in");
  lines.push("");
  if (withVtb) {
    lines.push(
      `- Cancel rate: ${formatRate(withVtb.bargeInCancelRate)}`,
    );
    lines.push(
      `- Cancel latency P50/P95: ${withVtb.bargeInCancelLatencyMs.p50.toFixed(0)} / ${withVtb.bargeInCancelLatencyMs.p95.toFixed(0)} ms`,
    );
  }
  lines.push("");
  lines.push("## ASR transcript samples");
  lines.push("");
  for (const sample of report.transcriptSamples.slice(0, 12)) {
    lines.push(`- \`${sample.taskId}\``);
    lines.push(`  - spoken: ${sample.spokenText}`);
    lines.push(`  - asr: ${sample.asrTranscript}`);
    lines.push(`  - notes: ${sample.driftNotes}`);
  }
  lines.push("");
  lines.push("## Top with-vtb failure buckets");
  lines.push("");
  if (report.withVtbFailureBuckets.length === 0) {
    lines.push("- none");
  } else {
    for (const bucket of report.withVtbFailureBuckets) {
      lines.push(`- **${bucket.rootCause}** (${bucket.count})`);
      for (const example of bucket.examples) {
        lines.push(`  - ${example}`);
      }
    }
  }
  lines.push("");
  lines.push("## Notes");
  lines.push("");
  for (const note of report.notes) {
    lines.push(`- ${note}`);
  }
  lines.push("");
  return lines.join("\n");
}
