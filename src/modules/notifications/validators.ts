import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.12. */
export const notificationRowSchema = z.object({
  id: z.string(),
  userId: z.string(),
  type: z.string(),
  actorId: z.string().optional(),
  issueId: z.string().optional(),
  title: z.string(),
  snippet: z.string().optional(),
  readAt: z.string().optional(),
  snoozedUntil: z.string().optional(),
  createdAt: z.string(),
});
