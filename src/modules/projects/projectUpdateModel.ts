import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.8 — ProjectUpdateData. `body` is a markdown-ish snapshot, same convention as Issue.description. */
const projectUpdateSchema = wireSchema({
  projectId: { type: String, required: true },
  authorId: { type: String, required: true },
  health: {
    type: String,
    enum: ["onTrack", "atRisk", "offTrack", "noUpdate"],
    required: true,
  },
  body: { type: String, required: true },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

projectUpdateSchema.index({ workspaceId: 1, projectId: 1 });

export const ProjectUpdateModel = model("ProjectUpdate", projectUpdateSchema, "project_updates");
