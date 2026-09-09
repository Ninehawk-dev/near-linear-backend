import { z } from "zod";

/** Mirrors core/sync-engine/sharedSchemas.ts — the Mongoose side of these same shapes. */
export const resourceLinkValidator = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
});

export const reactionValidator = z.object({
  emoji: z.string(),
  userIds: z.array(z.string()),
});

export const attachmentValidator = z.object({
  id: z.string(),
  name: z.string(),
  size: z.number(),
  type: z.string(),
  dataUrl: z.string().optional(),
});

export const priorityValidator = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
