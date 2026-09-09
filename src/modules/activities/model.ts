import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/**
 * frontend/BACKEND_API.md §4.11 — ActivityData. `from`/`to` are human-readable values
 * ("Backlog" -> "In Progress"), never ids. Phase 10 generates these server-side as a side effect
 * of Issue/Comment mutations; client-sent creates are still accepted (idempotent by id).
 */
const activitySchema = wireSchema({
  issueId: { type: String, required: false }, // exactly one of issueId/projectId in practice
  projectId: { type: String, required: false },
  actorId: { type: String, required: true },
  type: {
    type: String,
    enum: [
      "created",
      "stateChanged",
      "priorityChanged",
      "assigneeChanged",
      "labelAdded",
      "labelRemoved",
      "projectChanged",
      "milestoneCompleted",
      "commented",
    ],
    required: true,
  },
  from: { type: String, required: false },
  to: { type: String, required: false },
  createdAt: { type: String, required: true },
});

activitySchema.index({ workspaceId: 1, issueId: 1, createdAt: 1 });
activitySchema.index({ workspaceId: 1, projectId: 1, createdAt: 1 });

export const ActivityModel = model("Activity", activitySchema, "activities");
