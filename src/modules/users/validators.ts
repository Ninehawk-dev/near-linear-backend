import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.2. */
export const userRowSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  displayName: z.string(),
  initials: z.string(),
  avatarColor: z.string(),
  avatarUrl: z.string().optional(),
  role: z.enum(["admin", "member", "guest"]).optional(),
  joinedAt: z.string().optional(),
  title: z.string().optional(),
});
