import type { Model } from "mongoose";
import { REGISTRY } from "../core/sync-engine/registry";
import { toWireShape } from "../core/sync-engine/schemaHelpers";
import { MODEL_NAMES, type ModelName } from "../core/sync-engine/wireTypes";

/**
 * ModelName -> Mongoose model, derived from the real sync-engine registry (Phase 6) so seeding and
 * schema tests never drift from what the mutation/bootstrap routes actually use.
 */
export const MODEL_MAP: Record<ModelName, Model<any>> = Object.fromEntries(
  MODEL_NAMES.map((name) => [name, REGISTRY[name].model]),
) as Record<ModelName, Model<any>>;

/** Converts a fixture row (`{ id, ...fields }`) into a Mongo document by stamping `workspaceId` on. */
export function toDocument(
  data: Record<string, unknown> & { id: string },
  workspaceId: string,
): Record<string, unknown> {
  return { ...data, workspaceId };
}

/**
 * Reverses toDocument, for comparing what's stored back against the original fixture shape.
 * Thin wrapper over core/sync-engine/schemaHelpers.ts:toWireShape — same stripping logic every
 * wire-facing response needs.
 */
export function fromDocument(doc: Record<string, unknown>): Record<string, unknown> & { id: string } {
  return toWireShape(doc) as Record<string, unknown> & { id: string };
}
