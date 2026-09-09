import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.17 — InitiativeData. `slug` is route + copy-link identity, like Project.slug. */
const initiativeSchema = wireSchema({
  slug: { type: String, required: true }, // "q4-platform-2f9c"
  name: { type: String, required: true },
  description: { type: String, required: false },
  status: {
    type: String,
    enum: ["planned", "active", "completed", "canceled"],
    required: true,
  },
  ownerId: { type: String, required: false },
  projectIds: { type: [String], required: true }, // rolled-up projects
  targetDate: { type: String, required: false },
  sortOrder: { type: Number, required: true },
  createdAt: { type: String, required: true },
  updatedAt: { type: String, required: true },
});

initiativeSchema.index({ workspaceId: 1, slug: 1 }, { unique: true });

export const InitiativeModel = model("Initiative", initiativeSchema, "initiatives");
