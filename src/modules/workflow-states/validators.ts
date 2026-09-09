import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.4. */
export const workflowStateRowSchema = z.object({
  id: z.string(),
  teamId: z.string(),
  name: z.string(),
  color: z.string(),
  description: z.string().optional(),
  category: z.enum(["triage", "backlog", "unstarted", "started", "completed", "canceled"]),
  position: z.number(),
});
