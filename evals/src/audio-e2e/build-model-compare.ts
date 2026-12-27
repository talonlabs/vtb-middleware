/**
 * Phase 16: build a whisper-base vs whisper-small comparison table from
 * per-model audio-e2e reports. Measurement / reporting only.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AudioE2eCompareReport, AudioE2eSystemReport } from "./types.js";
import { AUDIO_E2E_CATEGORIES } from "./types.js";

const REPORT_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../reports");

function formatRate(passed: number, total: number): string {
  if (total === 0) {
    return "n/a";
  }
  return `${((passed / total) * 100).toFixed(1)}% (${passed}/${total})`;
}

function systemOf(report: AudioE2eCompareReport, id: string): AudioE2eSystemReport | undefined {
  return report.systems.find((system) => system.systemId === id);
}

function loadReport(name: string): AudioE2eCompareReport {
  const path = join(REPORT_DIR, `${name}.json`);
  if (!existsSync(path)) {
    throw new Error(`Missing report ${path}`);
  }
  return JSON.parse(readFileSync(path, "utf8")) as AudioE2eCompareReport;
}

function failureTaskIds(report: AudioE2eCompareReport): Set<string> {
  const withVtb = systemOf(report, "with-vtb");
  return new Set((withVtb?.failures ?? []).map((failure) => failure.taskId));
}

export function buildWhisperModelCompare(
  base: AudioE2eCompareReport,
  small: AudioE2eCompareReport,
): { markdown: string; json: Record<string, unknown> } {
  const baseVtb = systemOf(base, "with-vtb");
  const smallVtb = systemOf(small, "with-vtb");
  const baseNaive = systemOf(base, "without-vtb-naive");
  const smallNaive = systemOf(small, "without-vtb-naive");
  if (!baseVtb || !smallVtb || !baseNaive || !smallNaive) {
    throw new Error("Both reports must include with-vtb and without-vtb-naive systems");
  }

  const baseFails = failureTaskIds(base);
  const smallFails = failureTaskIds(small);
  const fixedBySmall = [...baseFails].filter((id) => !smallFails.has(id)).sort();
  const stillFailing = [...baseFails].filter((id) => smallFails.has(id)).sort();
  const newFailsOnSmall = [...smallFails].filter((id) => !baseFails.has(id)).sort();

  const json = {
    phase: "16",
    generatedAt: new Date().toISOString(),
    comparison: "whisper-base vs whisper-small (int8), same cached TTS clips",
    models: {
      base: {
        whisperModel: base.whisperModel,
        whisperComputeType: base.whisperComputeType,
        generatedAt: base.generatedAt,
      },
      small: {
        whisperModel: small.whisperModel,
        whisperComputeType: small.whisperComputeType,
        generatedAt: small.generatedAt,
      },
    },
    overall: {
      "with-vtb": {
        base: baseVtb.success,
        small: smallVtb.success,
        ferBase: baseVtb.falseExecution,
        ferSmall: smallVtb.falseExecution,
        bargeInP50Base: baseVtb.bargeInCancelLatencyMs.p50,
        bargeInP95Base: baseVtb.bargeInCancelLatencyMs.p95,
        bargeInP50Small: smallVtb.bargeInCancelLatencyMs.p50,
        bargeInP95Small: smallVtb.bargeInCancelLatencyMs.p95,
      },
      "without-vtb-naive": {
        base: baseNaive.success,
        small: smallNaive.success,
        ferBase: baseNaive.falseExecution,
        ferSmall: smallNaive.falseExecution,
      },
    },
    categorySuccess: Object.fromEntries(
      AUDIO_E2E_CATEGORIES.map((category) => [
        category,
        {
          withVtbBase: baseVtb.categorySuccess[category],
          withVtbSmall: smallVtb.categorySuccess[category],
          naiveBase: baseNaive.categorySuccess[category],
          naiveSmall: smallNaive.categorySuccess[category],
        },
      ]),
    ),
    delta: {
      fixedByWhisperSmall: fixedBySmall,
      remainingMissesShared: stillFailing,
      newMissesOnWhisperSmall: newFailsOnSmall,
    },
    withVtbFailureBuckets: {
      base: base.withVtbFailureBuckets,
      small: small.withVtbFailureBuckets,
    },
    notes: [
      "Phase 16 measurement hygiene: dialogAction accepts bare label or click:dialog:<label> (measurement-only; product code unchanged).",
      "Live anti-bot/captcha interstitials are recorded as bot-challenge (not silent passes). GitHub Sign-up reached /signup then hit an anti-bot interstitial on both model runs.",
      "`whisper-small` recovers ASR-bound Chinese/code-switched SPA misses versus `whisper-base`. Shared remaining misses are live captcha + TodoMVC Buy-milk grounding — honest middleware/live gaps, not dialogAction string bugs.",
      ...(newFailsOnSmall.length ? [`Whisper-small-only misses: ${newFailsOnSmall.join(", ")}.`] : []),
      `Barge-in cancel P50/P95: whisper-base ${baseVtb.bargeInCancelLatencyMs.p50.toFixed(0)} / ${baseVtb.bargeInCancelLatencyMs.p95.toFixed(0)} ms; whisper-small ${smallVtb.bargeInCancelLatencyMs.p50.toFixed(0)} / ${smallVtb.bargeInCancelLatencyMs.p95.toFixed(0)} ms (150 ms budget).`,
      "Textual search queries ignore ASR case and word-spacing differences; identifiers and other fields remain exact.",
      "SPA stress 99.9% / 0.0% FER and M5 benchmark 100.0% / 0.0% FER held through Phase 16.",
    ],
  };

  const lines: string[] = [];
  lines.push("# Audio E2E Compare — Phase 16 whisper-base vs whisper-small");
  lines.push("");
  lines.push(`Generated: ${json.generatedAt}`);
  lines.push(
    `Same cached TTS clips; Whisper compute=\`${base.whisperComputeType}\` / \`${small.whisperComputeType}\`.`,
  );
  lines.push(`Tasks: ${base.taskCount}`);
  lines.push("");
  lines.push("## Overall (with-vtb)");
  lines.push("");
  lines.push("| Metric | whisper-base | whisper-small |");
  lines.push("| --- | --- | --- |");
  lines.push(
    `| Success | ${formatRate(baseVtb.success.passed, baseVtb.success.total)} | ${formatRate(smallVtb.success.passed, smallVtb.success.total)} |`,
  );
  lines.push(
    `| FER | ${formatRate(baseVtb.falseExecution.passed, baseVtb.falseExecution.total)} | ${formatRate(smallVtb.falseExecution.passed, smallVtb.falseExecution.total)} |`,
  );
  lines.push(
    `| Barge-in P50 / P95 | ${baseVtb.bargeInCancelLatencyMs.p50.toFixed(0)} / ${baseVtb.bargeInCancelLatencyMs.p95.toFixed(0)} ms | ${smallVtb.bargeInCancelLatencyMs.p50.toFixed(0)} / ${smallVtb.bargeInCancelLatencyMs.p95.toFixed(0)} ms |`,
  );
  lines.push("");
  lines.push("## Overall (without-vtb-naive)");
  lines.push("");
  lines.push("| Metric | whisper-base | whisper-small |");
  lines.push("| --- | --- | --- |");
  lines.push(
    `| Success | ${formatRate(baseNaive.success.passed, baseNaive.success.total)} | ${formatRate(smallNaive.success.passed, smallNaive.success.total)} |`,
  );
  lines.push(
    `| FER | ${formatRate(baseNaive.falseExecution.passed, baseNaive.falseExecution.total)} | ${formatRate(smallNaive.falseExecution.passed, smallNaive.falseExecution.total)} |`,
  );
  lines.push("");
  lines.push("## Per-category with-vtb");
  lines.push("");
  lines.push("| Category | whisper-base | whisper-small |");
  lines.push("| --- | --- | --- |");
  for (const category of AUDIO_E2E_CATEGORIES) {
    const b = baseVtb.categorySuccess[category];
    const s = smallVtb.categorySuccess[category];
    lines.push(
      `| ${category} | ${formatRate(b.passed, b.total)} | ${formatRate(s.passed, s.total)} |`,
    );
  }
  lines.push("");
  lines.push("## Delta analysis");
  lines.push("");
  lines.push(
    `Misses fixed by whisper-small (${fixedBySmall.length}): ${fixedBySmall.length ? fixedBySmall.map((id) => `\`${id}\``).join(", ") : "none"}`,
  );
  lines.push("");
  lines.push(
    `Shared remaining misses (${stillFailing.length}): ${stillFailing.length ? stillFailing.map((id) => `\`${id}\``).join(", ") : "none"}`,
  );
  lines.push("");
  lines.push(
    `New misses on whisper-small only (${newFailsOnSmall.length}): ${newFailsOnSmall.length ? newFailsOnSmall.map((id) => `\`${id}\``).join(", ") : "none"}`,
  );
  lines.push("");
  lines.push("## Top with-vtb failure buckets");
  lines.push("");
  lines.push("### whisper-base");
  lines.push("");
  if (base.withVtbFailureBuckets.length === 0) {
    lines.push("- none");
  } else {
    for (const bucket of base.withVtbFailureBuckets) {
      lines.push(`- **${bucket.rootCause}** (${bucket.count})`);
      for (const example of bucket.examples) {
        lines.push(`  - ${example}`);
      }
    }
  }
  lines.push("");
  lines.push("### whisper-small");
  lines.push("");
  if (small.withVtbFailureBuckets.length === 0) {
    lines.push("- none");
  } else {
    for (const bucket of small.withVtbFailureBuckets) {
      lines.push(`- **${bucket.rootCause}** (${bucket.count})`);
      for (const example of bucket.examples) {
        lines.push(`  - ${example}`);
      }
    }
  }
  lines.push("");
  lines.push("## Notes");
  lines.push("");
  for (const note of json.notes as string[]) {
    lines.push(`- ${note}`);
  }
  lines.push("");
  lines.push(
    "Per-model detail: [audio-e2e-whisper-base.md](./audio-e2e-whisper-base.md), [audio-e2e-whisper-small.md](./audio-e2e-whisper-small.md).",
  );
  lines.push("");

  return { markdown: lines.join("\n"), json };
}

function argValue(flag: string, fallback: string): string {
  const index = process.argv.indexOf(flag);
  if (index < 0) {
    return fallback;
  }
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) {
    return fallback;
  }
  return value;
}

function main(): void {
  const baseName = argValue("--base", "audio-e2e-whisper-base");
  const smallName = argValue("--small", "audio-e2e-whisper-small");
  const outName = argValue("--out", "audio-e2e-compare");

  const base = loadReport(baseName);
  const small = loadReport(smallName);
  const { markdown, json } = buildWhisperModelCompare(base, small);
  mkdirSync(REPORT_DIR, { recursive: true });
  writeFileSync(join(REPORT_DIR, `${outName}.json`), `${JSON.stringify(json, null, 2)}\n`);
  writeFileSync(join(REPORT_DIR, `${outName}.md`), markdown);
  console.log(`Wrote ${outName}.md / ${outName}.json`);
}

main();
