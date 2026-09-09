import { Schema, type SchemaDefinition, type SchemaOptions } from "mongoose";

/**
 * Every sync-wire model (frontend/BACKEND_API.md §4) keeps Mongoose's default ObjectId `_id` and
 * stores the client's own string id in a separate `id` field, unique per workspace via a compound
 * index — **not** globally unique via `_id` itself.
 *
 * This was originally going to be `_id: String` (docs/IMPLEMENTATION_PLAN.md §1, "Row id vs.
 * Mongo `_id`" decision) until a live round-trip test caught the flaw: `_id` is unique across the
 * *whole collection*, but the contract only ever guarantees a wire id is unique within one
 * workspace (each workspace is its own isolated IndexedDB on the client — see
 * frontend/BACKEND_API.md §1.1). This backend pools every workspace into shared collections, so
 * two workspaces both seeded from the same demo fixtures (or just unlucky) would collide on a
 * bare `_id`. The compound index below is the fix: `create` becomes an idempotent upsert keyed on
 * `{workspaceId, id}` via `updateOne(..., {upsert:true})` instead of `replaceOne({_id...})`.
 *
 * `workspaceId` is **not** part of the wire contract — it never appears in a bootstrap row or a
 * mutation payload — it is this backend's own scoping mechanism (docs/IMPLEMENTATION_PLAN.md §1,
 * "Workspace scoping" decision). Strip it (and `id` is redundant with it once stripped — keep
 * `id`, drop `_id`/`workspaceId`) before a row goes out over the wire; stamp `workspaceId` in from
 * the actor's session on every write.
 */
export function wireSchema(fields: SchemaDefinition, options: SchemaOptions = {}): Schema {
  const schema = new Schema(
    {
      id: { type: String, required: true },
      workspaceId: { type: String, required: true, index: true },
      ...fields,
    },
    { versionKey: false, ...options },
  );
  schema.index({ workspaceId: 1, id: 1 }, { unique: true });
  return schema;
}

/** ISO-8601 date/instant, stored verbatim as the string the client sent — never a Mongo `Date`. */
export const isoDate = { type: String };

/**
 * Strips this backend's server-internal fields (`_id`, `workspaceId`, `__v`) from a stored
 * document, leaving exactly the wire shape frontend/BACKEND_API.md §4 documents (the remaining
 * `id` field is the wire id). Used anywhere a stored row crosses back over to the client —
 * `/auth/me`'s embedded `User`/`Workspace` rows today, the bootstrap/mutation/delta routes in
 * Phase 6.
 */
export function toWireShape<T extends Record<string, unknown>>(
  doc: T,
): Omit<T, "_id" | "workspaceId" | "__v"> {
  const { _id, workspaceId, __v, ...fields } = doc as Record<string, unknown>;
  return fields as Omit<T, "_id" | "workspaceId" | "__v">;
}
