import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.18. No client write path exists today. */
export const cycleRowSchema = z.object({
  id: z.string(),
  teamId: z.string(),
  number: z.number(),
  name: z.string().optional(),
  startsAt: z.string(),
  endsAt: z.string(),
  cooldownEndsAt: z.string().optional(),
});
