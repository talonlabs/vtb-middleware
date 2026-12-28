import { z } from "zod";

export const TargetSchema = z
  .object({
    name: z.string().min(1).max(200),
    role: z.string().min(1).max(100).optional(),
    context: z.string().min(1).max(200).optional(),
    ordinal: z.number().int().positive().optional(),
  })
  .strict();

export const ActActionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("click"),
      target: TargetSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("type"),
      target: TargetSchema,
      text: z.string().min(1).max(2000),
    })
    .strict(),
  z
    .object({
      type: z.literal("select"),
      target: TargetSchema,
      value: z.string().min(1).max(200),
    })
    .strict(),
  z
    .object({
      type: z.literal("scroll"),
      direction: z.enum(["up", "down", "left", "right"]),
      amount: z.number().positive().max(100_000).optional(),
      target: TargetSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("navigate"),
      url: z.string().min(1).max(2000),
    })
    .strict(),
]);

export const ObserveInputSchema = z
  .object({
    query: z.string().min(1).max(200).optional(),
    role: z.string().min(1).max(100).optional(),
    viewport: z.boolean().optional(),
    limit: z.number().int().positive().max(50).optional(),
    cursor: z.string().min(1).max(400).optional(),
  })
  .strict();

export const ActInputSchema = z
  .object({
    requestId: z.string().min(1).max(100),
    snapshotId: z.string().min(1).max(200).optional(),
    dryRun: z.boolean().optional(),
    action: ActActionSchema,
  })
  .strict();

export const StatusInputSchema = z
  .object({
    requestId: z.string().min(1).max(100),
    waitMs: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();

export const CancelInputSchema = z
  .object({
    requestId: z.string().min(1).max(100),
  })
  .strict();

export const ResultTargetSchema = z
  .object({
    role: z.string(),
    name: z.string(),
    context: z.string().optional(),
  })
  .strict();

export const VtbMcpResultSchema = z
  .object({
    requestId: z.string().optional(),
    status: z.enum([
      "executed",
      "preview",
      "confirmation_required",
      "rejected",
      "canceled",
      "error",
    ]),
    decision: z.enum(["execute", "confirm", "reject"]).optional(),
    reason: z.string().optional(),
    target: ResultTargetSchema.optional(),
    confidence: z.number().optional(),
    candidates: z
      .array(
        z
          .object({
            role: z.string(),
            name: z.string(),
            context: z.string().optional(),
            ordinal: z.number().int().positive().optional(),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    page: z
      .object({
        url: z.string(),
        title: z.string(),
      })
      .optional(),
    latencyMs: z.number().optional(),
  })
  .strict();

export type Target = z.infer<typeof TargetSchema>;
export type ActAction = z.infer<typeof ActActionSchema>;
export type ObserveInput = z.infer<typeof ObserveInputSchema>;
export type ActInput = z.infer<typeof ActInputSchema>;
export type StatusInput = z.infer<typeof StatusInputSchema>;
export type CancelInput = z.infer<typeof CancelInputSchema>;
export type VtbMcpResult = z.infer<typeof VtbMcpResultSchema>;
