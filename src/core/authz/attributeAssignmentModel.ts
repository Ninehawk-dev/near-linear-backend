import { Schema, model } from "mongoose";

/** docs/IMPLEMENTATION_PLAN.md §4.1/§4.3 — a single attribute granted straight to a user, bypassing roles entirely (one-off exceptions). */
const attributeAssignmentSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    attributeId: { type: Schema.Types.ObjectId, ref: "Attribute", required: true },
    workspaceId: { type: String, required: true, index: true },
    scopeTeamId: { type: String, required: false },
    scopeProjectId: { type: String, required: false },
    assignedBy: { type: String, required: false },
    assignedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

attributeAssignmentSchema.index({ userId: 1, workspaceId: 1 });

export const AttributeAssignmentModel = model(
  "AttributeAssignment",
  attributeAssignmentSchema,
  "attribute_assignments",
);
