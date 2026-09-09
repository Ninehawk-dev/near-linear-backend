import { z } from "zod";

/**
 * Derives an update-payload schema from a model's full-row (create) schema: every field becomes
 * optional AND nullable, uniformly — nullable because §4.0 of the contract defines wire `null` as
 * "clear this field," and applying that uniformly (rather than hand-picking which fields are
 * "clearable") is deliberately permissive. Worst case a client sends `null` for a field nobody
 * would ever actually clear (e.g. `Issue.title`) and it gets unset — a client bug, not a server
 * integrity risk, and not worth the extra per-field bookkeeping to prevent.
 */
export function toUpdateSchema<Shape extends z.ZodRawShape>(
  rowSchema: z.ZodObject<Shape>,
): z.ZodObject<{ [K in keyof Shape]: z.ZodOptional<z.ZodNullable<Shape[K]>> }> {
  const shape = rowSchema.shape;
  const updateShape = {} as Record<string, z.ZodTypeAny>;
  for (const key of Object.keys(shape)) {
    updateShape[key] = shape[key]!.nullable().optional();
  }
  return z.object(updateShape) as z.ZodObject<{
    [K in keyof Shape]: z.ZodOptional<z.ZodNullable<Shape[K]>>;
  }>;
}

export function formatZodError(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("; ");
}
