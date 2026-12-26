import { readFileSync } from "node:fs";

export const AUDIO_E2E_SAMPLE_RATE = 16_000;
export const AUDIO_E2E_FRAME_MS = 40;

export interface PcmFrame {
  data: Uint8Array;
  timestampMs: number;
  energy: number;
}

export function readWavPcm16Mono(filePath: string): { sampleRate: number; pcm: Uint8Array } {
  const bytes = readFileSync(filePath);
  if (bytes.byteLength < 44) {
    throw new Error(`WAV too small: ${filePath}`);
  }
  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") {
    throw new Error(`Not a RIFF/WAV file: ${filePath}`);
  }

  let offset = 12;
  let sampleRate = AUDIO_E2E_SAMPLE_RATE;
  let pcm: Uint8Array | null = null;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = ascii(offset, 4);
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    if (chunkId === "fmt " && chunkSize >= 16) {
      const audioFormat = bytes.readUInt16LE(dataOffset);
      const channels = bytes.readUInt16LE(dataOffset + 2);
      sampleRate = bytes.readUInt32LE(dataOffset + 4);
      const bitsPerSample = bytes.readUInt16LE(dataOffset + 14);
      if (audioFormat !== 1 || channels !== 1 || bitsPerSample !== 16) {
        throw new Error(
          `Expected PCM s16le mono WAV, got format=${audioFormat} channels=${channels} bits=${bitsPerSample}`,
        );
      }
    } else if (chunkId === "data") {
      pcm = bytes.subarray(dataOffset, dataOffset + chunkSize);
      break;
    }
    offset = dataOffset + chunkSize + (chunkSize % 2);
  }
  if (!pcm) {
    throw new Error(`WAV missing data chunk: ${filePath}`);
  }
  return { sampleRate, pcm };
}

export function pcmFrameEnergy(pcm: Uint8Array): number {
  if (pcm.byteLength < 2) {
    return 0;
  }
  const sampleCount = Math.floor(pcm.byteLength / 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, sampleCount * 2);
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sumSquares += sample * sample;
  }
  return Math.min(1, Math.sqrt(sumSquares / sampleCount) * 4);
}

export function silencePcm(durationMs: number, sampleRate = AUDIO_E2E_SAMPLE_RATE): Uint8Array {
  const samples = Math.max(1, Math.floor((sampleRate * durationMs) / 1000));
  return new Uint8Array(samples * 2);
}

export function slicePcmFrames(
  pcm: Uint8Array,
  options: {
    sampleRate?: number;
    frameMs?: number;
    leadingSilenceMs?: number;
    trailingSilenceMs?: number;
    startTimestampMs?: number;
  } = {},
): PcmFrame[] {
  const sampleRate = options.sampleRate ?? AUDIO_E2E_SAMPLE_RATE;
  const frameMs = options.frameMs ?? AUDIO_E2E_FRAME_MS;
  const frameBytes = Math.max(2, Math.floor((sampleRate * frameMs) / 1000) * 2);
  const frames: PcmFrame[] = [];
  let timestampMs = options.startTimestampMs ?? Date.now();

  const pushBuffer = (buffer: Uint8Array) => {
    for (let offset = 0; offset < buffer.byteLength; offset += frameBytes) {
      const slice = buffer.subarray(offset, Math.min(buffer.byteLength, offset + frameBytes));
      const data = slice.byteLength === frameBytes ? slice.slice() : padFrame(slice, frameBytes);
      frames.push({
        data,
        timestampMs,
        energy: pcmFrameEnergy(data),
      });
      timestampMs += frameMs;
    }
  };

  if ((options.leadingSilenceMs ?? 0) > 0) {
    pushBuffer(silencePcm(options.leadingSilenceMs ?? 0, sampleRate));
  }
  pushBuffer(pcm);
  if ((options.trailingSilenceMs ?? 0) > 0) {
    pushBuffer(silencePcm(options.trailingSilenceMs ?? 0, sampleRate));
  }
  return frames;
}

function padFrame(slice: Uint8Array, frameBytes: number): Uint8Array {
  const out = new Uint8Array(frameBytes);
  out.set(slice);
  return out;
}
