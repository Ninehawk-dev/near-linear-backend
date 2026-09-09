import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.6 — LabelData. Absent `teamId` = workspace-scoped label. */
const labelSchema = wireSchema({
  name: { type: String, required: true },
  color: { type: String, required: true },
  teamId: { type: String, required: false },
  groupId: { type: String, required: false },
  isGroup: { type: Boolean, required: true },
});

labelSchema.index({ workspaceId: 1, teamId: 1 });

export const LabelModel = model("Label", labelSchema, "labels");
