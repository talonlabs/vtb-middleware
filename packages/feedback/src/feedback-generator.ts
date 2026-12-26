import type { ActionResult, ConfidenceEnvelope, Locale, MatchCandidate } from "@talonlabs/protocol";
import { catalogFor } from "./messages.js";
import type {
  FeedbackCandidateView,
  FeedbackGenerateInput,
  StructuredUiFeedback,
} from "./types.js";

export class FeedbackGenerator {
  generate(input: FeedbackGenerateInput): StructuredUiFeedback {
    const locale = input.locale;
    const catalog = catalogFor(locale);
    const targetLabel =
      input.targetLabel ??
      input.envelope?.selectedCandidate?.crossLingual.matchedText ??
      input.envelope?.candidates[0]?.crossLingual.matchedText ??
      "";

    if (input.result && !input.result.success) {
      return this.fromError(locale, input.result, catalog.error(input.result.errorCode), input.envelope);
    }

    if (input.envelope?.decision === "reject") {
      const reason = input.envelope.failClosedReason ?? "LOW_CONFIDENCE";
      const message = catalog.reject(reason);
      return this.build({
        locale,
        severity: "error",
        title: catalog.errorTitle,
        spoken: `${message.spoken} ${message.recovery}`.trim(),
        decision: "reject",
        failClosedReason: reason,
        errorCode: input.result?.errorCode ?? null,
        candidates: topCandidates(input.envelope, 2),
        recoverySuggestion: message.recovery,
      });
    }

    if (input.envelope?.decision === "confirm") {
      const highRisk = input.envelope.failClosedReason === "HIGH_RISK_CONFIRMATION_REQUIRED";
      const candidates = topCandidates(input.envelope, highRisk ? 1 : 2);
      const first =
        input.envelope.selectedCandidate?.crossLingual.matchedText ||
        candidates[0]?.label ||
        targetLabel ||
        "the first match";
      const second = highRisk ? null : (candidates[1]?.label ?? null);
      const spoken = highRisk
        ? catalog.highRiskConfirm(input.action, first)
        : catalog.confirm(first, second);
      return this.build({
        locale,
        severity: "confirm",
        title: catalog.confirmTitle,
        spoken,
        decision: "confirm",
        failClosedReason: input.envelope.failClosedReason,
        errorCode: null,
        candidates,
        recoverySuggestion: null,
      });
    }

    if (input.result?.success || input.envelope?.decision === "execute") {
      const spoken = catalog.success(input.action, targetLabel);
      return this.build({
        locale,
        severity: "success",
        title: catalog.successTitle,
        spoken,
        decision: "execute",
        failClosedReason: null,
        errorCode: "NONE",
        candidates: input.envelope ? topCandidates(input.envelope, 1) : [],
        recoverySuggestion: null,
      });
    }

    return this.build({
      locale,
      severity: "error",
      title: catalog.errorTitle,
      spoken: `${catalog.missing.spoken} ${catalog.missing.recovery}`.trim(),
      decision: "error",
      failClosedReason: null,
      errorCode: null,
      candidates: [],
      recoverySuggestion: catalog.missing.recovery,
    });
  }

  fromEnvelope(
    envelope: ConfidenceEnvelope,
    context: { locale: Locale; action?: FeedbackGenerateInput["action"]; targetLabel?: string },
  ): StructuredUiFeedback {
    return this.generate({
      locale: context.locale,
      envelope,
      action: context.action,
      targetLabel: context.targetLabel,
    });
  }

  fromActionResult(
    result: ActionResult,
    context: { locale: Locale; action?: FeedbackGenerateInput["action"]; targetLabel?: string },
  ): StructuredUiFeedback {
    return this.generate({
      locale: context.locale,
      result,
      action: context.action,
      targetLabel: context.targetLabel,
    });
  }

  private fromError(
    locale: Locale,
    result: ActionResult,
    message: { spoken: string; recovery: string },
    envelope?: ConfidenceEnvelope,
  ): StructuredUiFeedback {
    const catalog = catalogFor(locale);
    return this.build({
      locale,
      severity: "error",
      title: catalog.errorTitle,
      spoken: `${message.spoken} ${message.recovery}`.trim(),
      decision: "error",
      failClosedReason: envelope?.failClosedReason ?? null,
      errorCode: result.errorCode,
      candidates: envelope ? topCandidates(envelope, 2) : [],
      recoverySuggestion: message.recovery,
    });
  }

  private build(
    value: Omit<StructuredUiFeedback, "body" | "ui">,
  ): StructuredUiFeedback {
    return {
      ...value,
      body: value.spoken,
      ui: {
        title: value.title,
        body: value.spoken,
      },
    };
  }
}

function topCandidates(envelope: ConfidenceEnvelope, limit: number): FeedbackCandidateView[] {
  return [...envelope.candidates]
    .sort((left, right) => left.rank - right.rank)
    .slice(0, limit)
    .map((candidate) => toCandidateView(candidate));
}

function toCandidateView(candidate: MatchCandidate): FeedbackCandidateView {
  return {
    rank: candidate.rank,
    elementId: candidate.elementId,
    label: candidate.crossLingual.matchedText || candidate.elementId,
    score: candidate.score,
  };
}
