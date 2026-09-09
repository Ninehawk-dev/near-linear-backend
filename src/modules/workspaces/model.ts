import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.1 — WorkspaceData. Created for real as of Phase 7 (POST /workspaces). */
const workspaceSchema = wireSchema({
  slug: { type: String, required: true },
  name: { type: String, required: true },
  createdAt: { type: String, required: true },
});

/**
 * `slug` is the one genuinely GLOBAL uniqueness constraint in this whole schema (it's the
 * `/<slug>/...` route segment — frontend/src/lib/workspace/workspaces.ts's own comment calls this
 * out explicitly). The generic `{workspaceId, id}` compound index every other wireSchema field
 * gets is the wrong shape here: a Workspace document's own `workspaceId` always equals its own
 * `id` (self-referential, §1), so a compound index on `{workspaceId, slug}` is trivially unique
 * per document by construction and enforces nothing real across *different* workspaces. Found via
 * this exact reasoning while building Phase 7's real `POST /workspaces` — nothing had exercised
 * slug collisions before that.
 */
workspaceSchema.index({ slug: 1 }, { unique: true });

export const WorkspaceModel = model("Workspace", workspaceSchema, "workspaces");
