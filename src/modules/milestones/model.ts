import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.9 — MilestoneData. `targetDate` is cleared with wire `null`. */
const milestoneSchema = wireSchema({
  projectId: { type: String, required: true },
  name: { type: String, required: true },
  description: { type: String, required: false },
  targetDate: { type: String, required: false },
  sortOrder: { type: Number, required: true },
});

milestoneSchema.index({ workspaceId: 1, projectId: 1 });

export const MilestoneModel = model("Milestone", milestoneSchema, "milestones");
