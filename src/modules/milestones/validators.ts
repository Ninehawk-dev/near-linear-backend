import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.9. */
export const milestoneRowSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string().optional(),
  targetDate: z.string().optional(),
  sortOrder: z.number(),
});
