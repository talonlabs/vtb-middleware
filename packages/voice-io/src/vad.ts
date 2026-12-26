export const DEFAULT_SPEECH_ENERGY_THRESHOLD = 0.5;
export const DEFAULT_SILENCE_TIMEOUT_MS = 700;

export interface VadConfig {
  speechEnergyThreshold: number;
  silenceTimeoutMs: number;
}

export type VadTransition = "speech_start" | "speech_continue" | "silence_start" | "idle";

export class VoiceActivityDetector {
  private readonly threshold: number;
  private speaking = false;
  private trailingSilence = false;

  constructor(config: Partial<VadConfig> = {}) {
    this.threshold = config.speechEnergyThreshold ?? DEFAULT_SPEECH_ENERGY_THRESHOLD;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  reset(): void {
    this.speaking = false;
    this.trailingSilence = false;
  }

  push(energy: number): VadTransition {
    if (energy >= this.threshold) {
      // Treat resume-after-silence as a fresh onset so callers can barge in
      // and replace abandoned mid-turn buffers without waiting for Whisper.
      const started = !this.speaking || this.trailingSilence;
      this.speaking = true;
      this.trailingSilence = false;
      return started ? "speech_start" : "speech_continue";
    }

    if (this.speaking && !this.trailingSilence) {
      this.trailingSilence = true;
      return "silence_start";
    }

    return this.speaking ? "silence_start" : "idle";
  }

  markTurnEnded(): void {
    this.reset();
  }
}
