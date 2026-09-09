import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.4 — WorkflowStateData. Board/group order follows the fixed CATEGORY_ORDER sequence. */
const workflowStateSchema = wireSchema({
  teamId: { type: String, required: true },
  name: { type: String, required: true },
  color: { type: String, required: true },
  description: { type: String, required: false },
  category: {
    type: String,
    enum: ["triage", "backlog", "unstarted", "started", "completed", "canceled"],
    required: true,
  },
  position: { type: Number, required: true },
});

workflowStateSchema.index({ workspaceId: 1, teamId: 1 });

export const WorkflowStateModel = model("WorkflowState", workflowStateSchema, "workflow_states");
