import { z } from "zod";
import { resourceLinkValidator } from "../../core/sync-engine/sharedValidators";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.3. */
export const teamRowSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  icon: z.string(),
  color: z.string(),
  sortOrder: z.number(),
  cyclesEnabled: z.boolean(),
  triageEnabled: z.boolean(),
  issueCounter: z.number(),
  memberIds: z.array(z.string()).optional(),
  description: z.string().optional(),
  resources: z.array(resourceLinkValidator).optional(),
  notifySubscriberIds: z.array(z.string()).optional(),
});
