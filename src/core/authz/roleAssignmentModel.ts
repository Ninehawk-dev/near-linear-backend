import { Schema, model } from "mongoose";

/** docs/IMPLEMENTATION_PLAN.md §4.1/§4.3 — a user holding a role, optionally scoped to one team/project (e.g. "Team Lead" scoped to a single team). */
const roleAssignmentSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    roleId: { type: Schema.Types.ObjectId, ref: "Role", required: true },
    workspaceId: { type: String, required: true, index: true },
    scopeTeamId: { type: String, required: false },
    scopeProjectId: { type: String, required: false },
    assignedBy: { type: String, required: false },
    assignedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

roleAssignmentSchema.index({ userId: 1, workspaceId: 1 });

export const RoleAssignmentModel = model("RoleAssignment", roleAssignmentSchema, "role_assignments");
