import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";
import { resourceLinkSchema } from "../../core/sync-engine/sharedSchemas";

/** frontend/BACKEND_API.md §4.7 — ProjectData. `slug` lookup is exact-match, case-sensitive (unlike Team.key/Issue.identifier). */
const projectSchema = wireSchema({
  slug: { type: String, required: true }, // "driver-app-0f150687c354"
  name: { type: String, required: true },
  icon: { type: String, required: false },
  color: { type: String, required: true },
  summary: { type: String, required: false },
  description: { type: String, required: false },
  statusCategory: {
    type: String,
    enum: ["backlog", "planned", "started", "completed", "canceled"],
    required: true,
  },
  health: {
    type: String,
    enum: ["onTrack", "atRisk", "offTrack", "noUpdate"],
    required: true,
  },
  priority: { type: Number, enum: [0, 1, 2, 3, 4], required: true },
  leadId: { type: String, required: false },
  memberIds: { type: [String], required: true }, // may be []
  teamIds: { type: [String], required: true }, // a project can span teams
  startDate: { type: String, required: false },
  targetDate: { type: String, required: false },
  // `default: undefined` suppresses Mongoose's automatic `[]` default for array paths (§4.0:
  // absent optional fields must stay absent, not materialize as `[]`).
  labelIds: { type: [String], required: false, default: undefined },
  resources: { type: [resourceLinkSchema], required: false, default: undefined },
  dependsOnIds: { type: [String], required: false, default: undefined },
  sortOrder: { type: Number, required: true }, // fractional
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

projectSchema.index({ workspaceId: 1, slug: 1 }, { unique: true });

export const ProjectModel = model("Project", projectSchema, "projects");
