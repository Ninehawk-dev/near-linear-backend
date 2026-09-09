import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 11, task 3 — server-internal, NOT a wire model (same category
 * as `WorkspaceMembership`). One row per workspace, created lazily on first read/write. Absent (or
 * `signupApprovalRequired: false`, the default) preserves every existing test's and every current
 * deployment's behavior exactly: self-serve `/auth/signup` grants immediate `active` membership,
 * same as before this phase. Only a workspace that explicitly opts in gets the new
 * pending-until-approved behavior.
 */
const workspaceSettingsSchema = new Schema(
  {
    workspaceId: { type: String, required: true, unique: true },
    signupApprovalRequired: { type: Boolean, required: true, default: false },
  },
  { versionKey: false },
);

export const WorkspaceSettingsModel = model(
  "WorkspaceSettings",
  workspaceSettingsSchema,
  "workspace_settings",
);
