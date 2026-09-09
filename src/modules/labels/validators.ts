import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.6. */
export const labelRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  teamId: z.string().optional(),
  groupId: z.string().optional(),
  isGroup: z.boolean(),
});
