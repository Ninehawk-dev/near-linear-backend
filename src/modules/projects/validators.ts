import { z } from "zod";
import { priorityValidator, resourceLinkValidator } from "../../core/sync-engine/sharedValidators";

const projectHealthValidator = z.enum(["onTrack", "atRisk", "offTrack", "noUpdate"]);

/** Full-row (create) shape — frontend/BACKEND_API.md §4.7. `slug` is required in the STORED shape, but
 * optional here: Phase 9's create hook (./hooks.ts) generates one when the client omits it, matching
 * §11.5's create_project MCP tool convention (`name-slug-<12hex>`). */
export const projectRowSchema = z.object({
  id: z.string(),
  slug: z.string().optional(),
  name: z.string(),
  icon: z.string().optional(),
  color: z.string(),
  summary: z.string().optional(),
  description: z.string().optional(),
  statusCategory: z.enum(["backlog", "planned", "started", "completed", "canceled"]),
  health: projectHealthValidator,
  priority: priorityValidator,
  leadId: z.string().optional(),
  memberIds: z.array(z.string()),
  teamIds: z.array(z.string()),
  startDate: z.string().optional(),
  targetDate: z.string().optional(),
  labelIds: z.array(z.string()).optional(),
  resources: z.array(resourceLinkValidator).optional(),
  dependsOnIds: z.array(z.string()).optional(),
  sortOrder: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** Full-row (create) shape — frontend/BACKEND_API.md §4.8. */
export const projectUpdateRowSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  authorId: z.string(),
  health: projectHealthValidator,
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
