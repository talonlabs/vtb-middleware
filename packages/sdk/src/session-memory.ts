import type { ActionVerb, FailClosedReasonCode, RiskLevel } from "@talonlabs/protocol";
import type { RuntimeLifecycleState, TurnOutcome } from "@talonlabs/core";

export interface SessionTurnRecord {
  utterance: string;
  locale: string;
  state: RuntimeLifecycleState;
  action: ActionVerb;
  target: string | null;
  value: string | null;
  riskLevel: RiskLevel;
  requiresConfirmation: boolean;
  failClosedReason: FailClosedReasonCode | null;
}

export interface SessionMemorySnapshot {
  sessionId: string;
  turnCount: number;
  lastUtterance: string | null;
  lastTurn: SessionTurnRecord | null;
  history: SessionTurnRecord[];
  pendingConfirmationId: string | null;
  currentUrl: string | null;
}

export class SessionMemory {
  readonly sessionId: string;
  private turnCount = 0;
  private lastUtterance: string | null = null;
  private last: SessionTurnRecord | null = null;
  private readonly history: SessionTurnRecord[] = [];
  private pendingConfirmationId: string | null = null;
  private readonly urls: string[] = [];
  private urlIndex = -1;

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  get lastTurn(): SessionTurnRecord | null {
    return this.last;
  }

  nextSequence(): number {
    this.turnCount += 1;
    return this.turnCount;
  }

  setPendingConfirmationId(confirmationId: string | null): void {
    this.pendingConfirmationId = confirmationId;
  }

  currentUrl(): string | null {
    return this.urlIndex >= 0 ? (this.urls[this.urlIndex] ?? null) : null;
  }

  previousUrl(): string | null {
    return this.urlIndex > 0 ? (this.urls[this.urlIndex - 1] ?? null) : null;
  }

  nextUrl(): string | null {
    return this.urlIndex >= 0 && this.urlIndex < this.urls.length - 1
      ? (this.urls[this.urlIndex + 1] ?? null)
      : null;
  }

  observeUrl(url: string | null | undefined): void {
    if (!url) {
      return;
    }
    if (this.urlIndex < 0) {
      this.urls.push(url);
      this.urlIndex = 0;
      return;
    }
    if (url === this.urls[this.urlIndex]) {
      return;
    }
    if (this.urlIndex > 0 && url === this.urls[this.urlIndex - 1]) {
      this.urlIndex -= 1;
      return;
    }
    if (this.urlIndex < this.urls.length - 1 && url === this.urls[this.urlIndex + 1]) {
      this.urlIndex += 1;
      return;
    }
    this.urls.splice(this.urlIndex + 1);
    this.urls.push(url);
    this.urlIndex = this.urls.length - 1;
  }

  record(utterance: string, outcome: TurnOutcome): void {
    this.lastUtterance = utterance;
    this.observeUrl(outcome.result?.postAction.url ?? outcome.snapshot?.url ?? null);
    const record: SessionTurnRecord = {
      utterance,
      locale: outcome.intent?.language.locale ?? "en",
      state: outcome.state,
      action: outcome.intent?.action ?? "unknown",
      target: outcome.intent?.target?.normalized ?? outcome.intent?.target?.raw ?? null,
      value: typeof outcome.intent?.parameters.text === "string" ? outcome.intent.parameters.text : null,
      riskLevel: outcome.intent?.safety.riskLevel ?? "low",
      requiresConfirmation: outcome.intent?.safety.requiresConfirmation ?? false,
      failClosedReason: outcome.envelope?.failClosedReason ?? null,
    };
    this.last = record;
    this.history.push(record);
  }

  snapshot(): SessionMemorySnapshot {
    return {
      sessionId: this.sessionId,
      turnCount: this.turnCount,
      lastUtterance: this.lastUtterance,
      lastTurn: this.last,
      history: [...this.history],
      pendingConfirmationId: this.pendingConfirmationId,
      currentUrl: this.currentUrl(),
    };
  }
}
