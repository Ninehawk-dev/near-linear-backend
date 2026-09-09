import { z } from "zod";

/** Full-row (create) shape — frontend/BACKEND_API.md §4.1. Not used for POST /workspaces (see createWorkspaceInputSchema below) — this is the sync-engine registry's row shape. */
export const workspaceRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  createdAt: z.string(),
});

/**
 * Ported from frontend/src/lib/workspace/active.ts's `validateWorkspaceSlug` +
 * `RESERVED_SLUGS` — same shape rules the client already enforces, re-checked server-side since
 * client validation is never trustworthy on its own.
 */
const SLUG_MIN = 2;
const SLUG_MAX = 48;
const SLUG_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_SLUGS = new Set([
  "app",
  "api",
  "dev",
  "login",
  "logout",
  "onboarding",
  "settings",
  "static",
  "_next",
]);

export const createWorkspaceInputSchema = z.object({
  name: z.string().trim().min(1, "Workspace name is required"),
  slug: z
    .string()
    .trim()
    .min(SLUG_MIN, `Workspace URLs are at least ${SLUG_MIN} characters.`)
    .max(SLUG_MAX, `Workspace URLs are at most ${SLUG_MAX} characters.`)
    .regex(SLUG_SHAPE, "Use lowercase letters, numbers and single hyphens.")
    .refine((slug) => !RESERVED_SLUGS.has(slug), {
      message: "This URL is reserved for the app itself.",
    }),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInputSchema>;

export const switchWorkspaceParamsSchema = z.object({
  id: z.string().min(1),
});
