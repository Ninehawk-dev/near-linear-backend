import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.17. `slug` is required in the STORED shape, but
 * optional here: Phase 9's create hook (./hooks.ts) generates one when the client omits it, matching
 * §11.5's create_project MCP tool convention (`name-slug-<12hex>`). */
export const initiativeRowSchema = z.object({
  id: z.string(),
  slug: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  status: z.enum(["planned", "active", "completed", "canceled"]),
  ownerId: z.string().optional(),
  projectIds: z.array(z.string()),
  targetDate: z.string().optional(),
  sortOrder: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
