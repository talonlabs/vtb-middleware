import { createHash } from "node:crypto";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { AUDIO_E2E_SAMPLE_RATE } from "./pcm.js";

const CACHE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../.cache/audio-e2e");

export type TtsEngineId = "edge-tts" | "espeak-ng" | "gtts";

export interface SynthesizeOptions {
  text: string;
  voice?: string;
  localeHint?: "en" | "zh" | "mixed";
  cacheDir?: string;
}

export interface SynthesizeResult {
  wavPath: string;
  engine: TtsEngineId;
  voice: string;
  cached: boolean;
}

function defaultVoice(localeHint?: "en" | "zh" | "mixed", override?: string): string {
  if (override) {
    return override;
  }
  if (localeHint === "zh" || localeHint === "mixed") {
    return "zh-CN-XiaoxiaoNeural";
  }
  return "en-US-JennyNeural";
}

function cacheKey(text: string, voice: string, engine: string): string {
  return createHash("sha256").update(`${engine}|${voice}|${text}`).digest("hex").slice(0, 24);
}

async function runCommand(command: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function edgeTtsToWav(text: string, voice: string, wavPath: string): Promise<boolean> {
  const mp3Path = `${wavPath}.mp3`;
  const edge = await runCommand("edge-tts", ["--voice", voice, "--text", text, "--write-media", mp3Path]);
  if (edge.code !== 0) {
    return false;
  }
  const ffmpeg = await runCommand("ffmpeg", [
    "-y",
    "-i",
    mp3Path,
    "-ac",
    "1",
    "-ar",
    String(AUDIO_E2E_SAMPLE_RATE),
    "-sample_fmt",
    "s16",
    wavPath,
  ]);
  return ffmpeg.code === 0 && existsSync(wavPath);
}

async function espeakToWav(
  text: string,
  wavPath: string,
  localeHint?: "en" | "zh" | "mixed",
): Promise<boolean> {
  const voice = localeHint === "zh" || localeHint === "mixed" ? "zh" : "en";
  const rawPath = `${wavPath}.raw.wav`;
  const spoken = await runCommand("espeak-ng", ["-v", voice, "-w", rawPath, text]);
  if (spoken.code !== 0) {
    return false;
  }
  const ffmpeg = await runCommand("ffmpeg", [
    "-y",
    "-i",
    rawPath,
    "-ac",
    "1",
    "-ar",
    String(AUDIO_E2E_SAMPLE_RATE),
    "-sample_fmt",
    "s16",
    wavPath,
  ]);
  return ffmpeg.code === 0 && existsSync(wavPath);
}

let resolvedEngine: TtsEngineId | null = null;

export function getResolvedTtsEngine(): TtsEngineId {
  return resolvedEngine ?? "edge-tts";
}

export async function synthesizeSpokenWav(options: SynthesizeOptions): Promise<SynthesizeResult> {
  const cacheDir = options.cacheDir ?? CACHE_ROOT;
  mkdirSync(cacheDir, { recursive: true });
  const voice = defaultVoice(options.localeHint, options.voice);

  const edgeKey = cacheKey(options.text, voice, "edge-tts");
  const edgeWav = join(cacheDir, `${edgeKey}.wav`);
  if (existsSync(edgeWav)) {
    resolvedEngine = "edge-tts";
    return { wavPath: edgeWav, engine: "edge-tts", voice, cached: true };
  }

  try {
    if (await edgeTtsToWav(options.text, voice, edgeWav)) {
      resolvedEngine = "edge-tts";
      writeFileSync(
        join(cacheDir, `${edgeKey}.meta.json`),
        `${JSON.stringify(
          {
            engine: "edge-tts",
            voice,
            text: escapeCjkForMeta(options.text),
          },
          null,
          2,
        )}\n`,
      );
      return { wavPath: edgeWav, engine: "edge-tts", voice, cached: false };
    }
  } catch {
    // Fall through to espeak-ng.
  }

  const espeakVoice = options.localeHint === "zh" || options.localeHint === "mixed" ? "zh" : "en";
  const espeakKey = cacheKey(options.text, espeakVoice, "espeak-ng");
  const espeakWav = join(cacheDir, `${espeakKey}.wav`);
  if (existsSync(espeakWav)) {
    resolvedEngine = "espeak-ng";
    return { wavPath: espeakWav, engine: "espeak-ng", voice: espeakVoice, cached: true };
  }

  if (await espeakToWav(options.text, espeakWav, options.localeHint)) {
    resolvedEngine = "espeak-ng";
    writeFileSync(
      join(cacheDir, `${espeakKey}.meta.json`),
      `${JSON.stringify(
        {
          engine: "espeak-ng",
          voice: espeakVoice,
          text: escapeCjkForMeta(options.text),
        },
        null,
        2,
      )}\n`,
    );
    return { wavPath: espeakWav, engine: "espeak-ng", voice: espeakVoice, cached: false };
  }

  throw new Error(
    `Unable to synthesize TTS audio for text (${options.text.slice(0, 48)}). Install edge-tts or espeak-ng.`,
  );
}

export function audioE2eCacheRoot(): string {
  return CACHE_ROOT;
}

function escapeCjkForMeta(text: string): string {
  return text.replace(/[\u3400-\u9FFF\uF900-\uFAFF]/g, (char) => {
    const code = char.codePointAt(0);
    if (code == null) {
      return char;
    }
    return `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

export function readCachedMeta(
  wavPath: string,
): { engine?: string; voice?: string; text?: string } | null {
  const metaPath = `${wavPath.replace(/\.wav$/, "")}.meta.json`;
  if (!existsSync(metaPath)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(metaPath, "utf8")) as {
      engine?: string;
      voice?: string;
      text?: string;
    };
  } catch {
    return null;
  }
}
