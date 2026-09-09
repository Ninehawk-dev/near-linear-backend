import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.13. */
export const favoriteRowSchema = z.object({
  id: z.string(),
  userId: z.string(),
  entityType: z.enum(["issue", "project", "view", "team"]),
  entityId: z.string(),
  sortOrder: z.number(),
});
