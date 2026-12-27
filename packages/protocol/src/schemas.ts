import { z } from "zod";
import { SCHEMA_VERSION } from "./version.js";

export const LocaleSchema = z.enum(["en", "zh", "mixed"]);
export const DetectedLanguageSchema = z.enum(["en", "zh"]);
export const IsoTimestampSchema = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "timestamp must be a valid ISO-8601 datetime",
  });

export const LanguageMetadataSchema = z
  .object({
    locale: LocaleSchema,
    detectedLanguages: z.array(DetectedLanguageSchema).min(1),
    codeSwitching: z.boolean(),
    rawText: z.string(),
    normalizedText: z.string(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.locale === "mixed" && !value.codeSwitching) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "mixed locale requires codeSwitching=true",
        path: ["codeSwitching"],
      });
    }
    if (value.locale === "en" && !value.detectedLanguages.includes("en")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "en locale must include detected language en",
        path: ["detectedLanguages"],
      });
    }
    if (value.locale === "zh" && !value.detectedLanguages.includes("zh")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "zh locale must include detected language zh",
        path: ["detectedLanguages"],
      });
    }
    if (value.locale === "mixed") {
      const unique = new Set(value.detectedLanguages);
      if (!(unique.has("en") && unique.has("zh"))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "mixed locale must detect both en and zh",
          path: ["detectedLanguages"],
        });
      }
    }
  });

export const VoiceInputSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    sessionId: z.string().min(1),
    utteranceId: z.string().min(1),
    sequence: z.number().int().nonnegative(),
    kind: z.enum(["streaming", "final"]),
    transcript: z
      .object({
        raw: z.string(),
        normalized: z.string(),
      })
      .strict(),
    locale: LocaleSchema,
    language: LanguageMetadataSchema,
    bargeIn: z
      .object({
        active: z.boolean(),
        reason: z.enum(["user_speech", "explicit_cancel", "timeout"]).optional(),
      })
      .strict(),
    timestamp: IsoTimestampSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.locale !== value.language.locale) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "locale must match language.locale",
        path: ["language", "locale"],
      });
    }
    if (value.transcript.raw !== value.language.rawText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "transcript.raw must match language.rawText",
        path: ["transcript", "raw"],
      });
    }
    if (value.transcript.normalized !== value.language.normalizedText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "transcript.normalized must match language.normalizedText",
        path: ["transcript", "normalized"],
      });
    }
    if (value.kind === "streaming" && value.bargeIn.active && value.bargeIn.reason === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "active barge-in requires a reason",
        path: ["bargeIn", "reason"],
      });
    }
  });

export const ActionVerbSchema = z.enum([
  "click",
  "type",
  "select",
  "scroll",
  "navigate",
  "screenshot",
  "hover",
  "wait",
  "cancel",
  "unknown",
]);

export const RiskLevelSchema = z.enum(["low", "medium", "high", "critical"]);

export const TargetDescriptorSchema = z
  .object({
    raw: z.string().min(1),
    normalized: z.string().min(1),
    locale: LocaleSchema,
    roleHint: z.string().min(1).optional(),
    nameHint: z.string().min(1).optional(),
    ordinal: z.number().int().positive().optional(),
    spatialHint: z.enum(["left", "right", "above", "below", "first", "last"]).optional(),
    crossLingual: z.boolean(),
  })
  .strict();

export const IntentIRSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    intentId: z.string().min(1),
    sessionId: z.string().min(1),
    utteranceId: z.string().min(1),
    action: ActionVerbSchema,
    target: TargetDescriptorSchema.nullable(),
    parameters: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
    language: LanguageMetadataSchema,
    safety: z
      .object({
        riskLevel: RiskLevelSchema,
        requiresConfirmation: z.boolean(),
        reasons: z.array(z.string()),
      })
      .strict(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.safety.riskLevel === "high" || value.safety.riskLevel === "critical") &&
      !value.safety.requiresConfirmation
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "high and critical risk intents must require confirmation",
        path: ["safety", "requiresConfirmation"],
      });
    }
    if (value.action !== "navigate" && value.action !== "screenshot" && value.action !== "cancel" && value.action !== "wait" && value.action !== "unknown" && value.target === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "interactive actions require a target descriptor",
        path: ["target"],
      });
    }
  });

export const BoundingBoxSchema = z
  .object({
    x: z.number(),
    y: z.number(),
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
  })
  .strict();

export const DuplicateNameHintSchema = z
  .object({
    ambiguous: z.boolean(),
    duplicateCount: z.number().int().nonnegative(),
    sharedAccessibleName: z.string().nullable(),
    disambiguationKeys: z.array(z.string()),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.ambiguous && value.duplicateCount < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ambiguous duplicate-name hints require duplicateCount >= 2",
        path: ["duplicateCount"],
      });
    }
    if (!value.ambiguous && value.duplicateCount > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "duplicateCount > 1 must set ambiguous=true",
        path: ["ambiguous"],
      });
    }
  });

export const LandmarkRegionSchema = z.enum(["header", "nav", "main", "aside", "footer"]);

export const InteractiveElementSchema = z
  .object({
    elementId: z.string().min(1),
    fingerprint: z.string().min(1),
    role: z.string().min(1),
    accessibleName: z.string(),
    text: z.string(),
    tagName: z.string().min(1),
    attributes: z.record(z.string(), z.string()),
    boundingBox: BoundingBoxSchema,
    visible: z.boolean(),
    enabled: z.boolean(),
    focused: z.boolean(),
    href: z.string().min(1).optional(),
    landmark: LandmarkRegionSchema.optional(),
    duplicateName: DuplicateNameHintSchema,
    languageHints: z
      .object({
        accessibleNameLocale: LocaleSchema.optional(),
        textLocale: LocaleSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const DOMSnapshotSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    snapshotId: z.string().min(1),
    sessionId: z.string().min(1),
    url: z.string().min(1),
    title: z.string(),
    capturedAt: IsoTimestampSchema,
    viewport: z
      .object({
        width: z.number().positive(),
        height: z.number().positive(),
      })
      .strict(),
    elements: z.array(InteractiveElementSchema),
    pageLanguage: z.enum(["en", "zh", "mixed", "unknown"]).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    const fingerprints = new Set<string>();
    const names = new Map<string, number>();

    for (const [index, element] of value.elements.entries()) {
      if (ids.has(element.elementId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "elementId values must be unique within a snapshot",
          path: ["elements", index, "elementId"],
        });
      }
      ids.add(element.elementId);
      if (fingerprints.has(element.fingerprint)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "fingerprint values must be unique within a snapshot",
          path: ["elements", index, "fingerprint"],
        });
      }
      fingerprints.add(element.fingerprint);
      if (element.accessibleName.length > 0) {
        names.set(element.accessibleName, (names.get(element.accessibleName) ?? 0) + 1);
      }
    }

    for (const [index, element] of value.elements.entries()) {
      const count = names.get(element.accessibleName) ?? 0;
      if (count > 1 && !element.duplicateName.ambiguous) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "duplicate accessible names must set duplicateName.ambiguous=true",
          path: ["elements", index, "duplicateName", "ambiguous"],
        });
      }
    }
  });

export const CrossLingualMatchMetadataSchema = z
  .object({
    queryLocale: LocaleSchema,
    elementLocale: z.enum(["en", "zh", "mixed", "unknown"]),
    strategy: z.enum(["exact", "normalized", "transliteration", "translation", "semantic", "none"]),
    queryText: z.string(),
    matchedText: z.string(),
  })
  .strict();

export const MatchCandidateSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    elementId: z.string().min(1),
    fingerprint: z.string().min(1),
    score: z.number().min(0).max(1),
    rank: z.number().int().positive(),
    reasons: z.array(z.string()),
    crossLingual: CrossLingualMatchMetadataSchema,
  })
  .strict();

export const MatchDecisionSchema = z.enum(["execute", "confirm", "reject"]);

export const FailClosedReasonCodeSchema = z.enum([
  "AMBIGUOUS_DUPLICATE_NAME",
  "LOW_CONFIDENCE",
  "HIGH_RISK_CONFIRMATION_REQUIRED",
  "NO_CANDIDATE",
  "STALE_SNAPSHOT",
  "UNSUPPORTED_ACTION",
  "SAFETY_POLICY_BLOCK",
]);

export const ConfidenceEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    intentId: z.string().min(1),
    snapshotId: z.string().min(1),
    calibratedScore: z.number().min(0).max(1),
    decision: MatchDecisionSchema,
    failClosedReason: FailClosedReasonCodeSchema.nullable(),
    selectedCandidate: MatchCandidateSchema.nullable(),
    candidates: z.array(MatchCandidateSchema),
    thresholds: z
      .object({
        executeMin: z.number().min(0).max(1),
        confirmMin: z.number().min(0).max(1),
      })
      .strict(),
    policyNotes: z.array(z.string()),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.thresholds.confirmMin > value.thresholds.executeMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "confirmMin must be less than or equal to executeMin",
        path: ["thresholds", "confirmMin"],
      });
    }

    if (value.decision === "execute") {
      if (value.failClosedReason !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "execute decisions must not carry a fail-closed reason",
          path: ["failClosedReason"],
        });
      }
      if (value.selectedCandidate === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "execute decisions require a selected candidate",
          path: ["selectedCandidate"],
        });
      }
      if (value.calibratedScore < value.thresholds.executeMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "execute decisions require calibratedScore >= executeMin",
          path: ["calibratedScore"],
        });
      }
    }

    if (value.decision === "reject" && value.failClosedReason === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "reject decisions require a fail-closed reason",
        path: ["failClosedReason"],
      });
    }

    if (value.decision === "confirm" && value.failClosedReason === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "confirm decisions require an explicit fail-closed or confirmation reason",
        path: ["failClosedReason"],
      });
    }

    if (value.failClosedReason === "LOW_CONFIDENCE" && value.decision !== "reject") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "LOW_CONFIDENCE must fail closed with reject",
        path: ["decision"],
      });
    }

    if (value.failClosedReason === "AMBIGUOUS_DUPLICATE_NAME" && value.decision === "execute") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "AMBIGUOUS_DUPLICATE_NAME cannot execute",
        path: ["decision"],
      });
    }

    if (
      value.failClosedReason === "HIGH_RISK_CONFIRMATION_REQUIRED" &&
      value.decision !== "confirm"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "HIGH_RISK_CONFIRMATION_REQUIRED must use the confirm decision",
        path: ["decision"],
      });
    }

    if (value.failClosedReason === "NO_CANDIDATE" && value.selectedCandidate !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "NO_CANDIDATE cannot select a candidate",
        path: ["selectedCandidate"],
      });
    }
  });

export const ActionErrorCodeSchema = z.enum([
  "NONE",
  "ELEMENT_NOT_FOUND",
  "ELEMENT_NOT_INTERACTABLE",
  "TIMEOUT",
  "ABORTED",
  "NAVIGATION_FAILED",
  "ADAPTER_ERROR",
  "VALIDATION_FAILED",
  "REJECTED_BY_POLICY",
  "UNSUPPORTED_ACTION",
]);

export const ActionResultSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    actionId: z.string().min(1),
    sessionId: z.string().min(1),
    intentId: z.string().min(1),
    success: z.boolean(),
    errorCode: ActionErrorCodeSchema,
    errorMessage: z.string().nullable(),
    aborted: z.boolean(),
    postAction: z
      .object({
        url: z.string().min(1),
        title: z.string(),
        snapshotId: z.string().nullable(),
        interactiveElementCount: z.number().int().nonnegative(),
      })
      .strict(),
    latency: z
      .object({
        captureMs: z.number().nonnegative(),
        matchMs: z.number().nonnegative(),
        executeMs: z.number().nonnegative(),
        feedbackMs: z.number().nonnegative(),
        totalMs: z.number().nonnegative(),
      })
      .strict(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.success && value.errorCode !== "NONE") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "successful actions must use errorCode NONE",
        path: ["errorCode"],
      });
    }
    if (!value.success && value.errorCode === "NONE") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "failed actions must use a non-NONE error code",
        path: ["errorCode"],
      });
    }
    if (value.aborted && value.errorCode !== "ABORTED") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "aborted actions must use errorCode ABORTED",
        path: ["errorCode"],
      });
    }
    const parts =
      value.latency.captureMs +
      value.latency.matchMs +
      value.latency.executeMs +
      value.latency.feedbackMs;
    if (value.latency.totalMs + 1e-6 < parts) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "totalMs must be greater than or equal to the sum of latency parts",
        path: ["latency", "totalMs"],
      });
    }
  });

export const TelemetrySignalSchema = z.enum([
  "correction",
  "retry",
  "cancel",
  "confirm",
  "execute",
  "reject",
]);

export const TelemetryEventSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    eventId: z.string().min(1),
    sessionId: z.string().min(1),
    timestamp: IsoTimestampSchema,
    signal: TelemetrySignalSchema,
    intentId: z.string().min(1).nullable(),
    decision: MatchDecisionSchema.nullable(),
    failClosedReason: FailClosedReasonCodeSchema.nullable(),
    locale: LocaleSchema,
    redactedUtterance: z.string(),
    piiRedaction: z
      .object({
        applied: z.literal(true),
        categoriesRedacted: z.array(
          z.enum(["password", "token", "card_number", "email", "phone"]),
        ),
      })
      .strict(),
  })
  .strict();

export type Locale = z.infer<typeof LocaleSchema>;
export type LanguageMetadata = z.infer<typeof LanguageMetadataSchema>;
export type VoiceInput = z.infer<typeof VoiceInputSchema>;
export type ActionVerb = z.infer<typeof ActionVerbSchema>;
export type RiskLevel = z.infer<typeof RiskLevelSchema>;
export type TargetDescriptor = z.infer<typeof TargetDescriptorSchema>;
export type IntentIR = z.infer<typeof IntentIRSchema>;
export type BoundingBox = z.infer<typeof BoundingBoxSchema>;
export type DuplicateNameHint = z.infer<typeof DuplicateNameHintSchema>;
export type LandmarkRegion = z.infer<typeof LandmarkRegionSchema>;
export type InteractiveElement = z.infer<typeof InteractiveElementSchema>;
export type DOMSnapshot = z.infer<typeof DOMSnapshotSchema>;
export type CrossLingualMatchMetadata = z.infer<typeof CrossLingualMatchMetadataSchema>;
export type MatchCandidate = z.infer<typeof MatchCandidateSchema>;
export type MatchDecision = z.infer<typeof MatchDecisionSchema>;
export type FailClosedReasonCode = z.infer<typeof FailClosedReasonCodeSchema>;
export type ConfidenceEnvelope = z.infer<typeof ConfidenceEnvelopeSchema>;
export type ActionErrorCode = z.infer<typeof ActionErrorCodeSchema>;
export type ActionResult = z.infer<typeof ActionResultSchema>;
export type TelemetrySignal = z.infer<typeof TelemetrySignalSchema>;
export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;
