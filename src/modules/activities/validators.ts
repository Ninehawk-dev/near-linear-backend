import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.11. */
export const activityRowSchema = z.object({
  id: z.string(),
  issueId: z.string().optional(),
  projectId: z.string().optional(),
  actorId: z.string(),
  type: z.enum([
    "created",
    "stateChanged",
    "priorityChanged",
    "assigneeChanged",
    "labelAdded",
    "labelRemoved",
    "projectChanged",
    "milestoneCompleted",
    "commented",
  ]),
  from: z.string().optional(),
  to: z.string().optional(),
  createdAt: z.string(),
});
