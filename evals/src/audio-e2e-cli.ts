import { runAudioE2eCompare } from "./audio-e2e/runner.js";
import {
  buildAudioE2eSuiteTasks,
  countAudioE2eTasksByCategory,
  isAudioE2eSuite,
  type AudioE2eSuite,
} from "./audio-e2e/tasks.js";
import { renderAudioE2eMarkdown } from "./audio-e2e/report.js";

function parseArgs(argv: string[]): {
  smoke: boolean;
  limit: number | null;
  writeReports: boolean;
  json: boolean;
  whisperModel: string | undefined;
  whisperCompute: string | undefined;
  reportName: string | undefined;
  suite: AudioE2eSuite;
} {
  let smoke = false;
  let limit: number | null = null;
  let writeReports = true;
  let json = false;
  let whisperModel: string | undefined;
  let whisperCompute: string | undefined;
  let reportName: string | undefined;
  let suite: AudioE2eSuite = "baseline";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--smoke") {
      smoke = true;
      writeReports = false;
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--no-write") {
      writeReports = false;
      continue;
    }
    if (arg === "--limit") {
      const value = Number(argv[i + 1]);
      if (Number.isFinite(value) && value > 0) {
        limit = value;
      }
      i += 1;
      continue;
    }
    if (arg === "--whisper-model") {
      const value = argv[i + 1];
      if (value && !value.startsWith("--")) {
        whisperModel = value;
        i += 1;
      }
      continue;
    }
    if (arg === "--whisper-compute") {
      const value = argv[i + 1];
      if (value && !value.startsWith("--")) {
        whisperCompute = value;
        i += 1;
      }
      continue;
    }
    if (arg === "--suite") {
      const value = argv[i + 1];
      if (!value || !isAudioE2eSuite(value)) {
        throw new Error(`--suite must be one of baseline, expansion, all (got ${value ?? "nothing"})`);
      }
      suite = value;
      i += 1;
      continue;
    }
    if (arg === "--report-name") {
      const value = argv[i + 1];
      if (value && !value.startsWith("--")) {
        reportName = value;
        i += 1;
      }
      continue;
    }
  }
  return { smoke, limit, writeReports, json, whisperModel, whisperCompute, reportName, suite };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (process.argv.includes("--list")) {
    const suiteArg = process.argv[process.argv.indexOf("--suite") + 1];
    const suite: AudioE2eSuite =
      process.argv.includes("--suite") && suiteArg && isAudioE2eSuite(suiteArg) ? suiteArg : "baseline";
    const counts = countAudioE2eTasksByCategory(suite);
    const total = buildAudioE2eSuiteTasks(suite).length;
    console.log(JSON.stringify({ suite, total, counts }, null, 2));
    return;
  }

  const report = await runAudioE2eCompare({
    smoke: args.smoke,
    limit: args.limit,
    writeReports: args.writeReports && !args.smoke,
    whisperModel: args.whisperModel ?? process.env.VTB_WHISPER_MODEL,
    whisperComputeType: args.whisperCompute ?? process.env.VTB_WHISPER_COMPUTE,
    reportName: args.reportName,
    suite: args.suite,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderAudioE2eMarkdown(report));
  }

  if (args.smoke) {
    const withVtb = report.systems.find((system) => system.systemId === "with-vtb");
    if (!withVtb || withVtb.success.total === 0) {
      console.error("audio-e2e smoke produced no with-vtb results");
      process.exitCode = 1;
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
