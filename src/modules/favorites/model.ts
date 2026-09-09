import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.13 — FavoriteData. */
const favoriteSchema = wireSchema({
  userId: { type: String, required: true },
  entityType: { type: String, enum: ["issue", "project", "view", "team"], required: true },
  entityId: { type: String, required: true },
  sortOrder: { type: Number, required: true },
});

favoriteSchema.index({ workspaceId: 1, userId: 1 });

export const FavoriteModel = model("Favorite", favoriteSchema, "favorites");
