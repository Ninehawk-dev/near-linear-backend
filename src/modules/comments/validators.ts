import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.10. */
export const commentRowSchema = z.object({
  id: z.string(),
  issueId: z.string(),
  authorId: z.string(),
  body: z.string(),
  parentId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
