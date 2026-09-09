import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 7, task 1 — server-internal, NOT a wire model. This is what
 * makes "a user belongs to N workspaces" real, and what Phase 11's approval flow (self-serve
 * signup landing as "pending") builds on. Deliberately distinct from `Team.memberIds` (§4.3,
 * unchanged) — that's which teams *within* a workspace a member sees; this is whether the account
 * can be in the workspace at all.
 */
const workspaceMembershipSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    workspaceId: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["active", "pending", "rejected", "removed"],
      required: true,
    },
    joinedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

workspaceMembershipSchema.index({ userId: 1, workspaceId: 1 }, { unique: true });

export const WorkspaceMembershipModel = model(
  "WorkspaceMembership",
  workspaceMembershipSchema,
  "workspace_memberships",
);
