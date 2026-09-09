import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md §4.1 — a fixed, developer-defined capability key (`issue:create`,
 * `team:manage`, ...). NOT admin-creatable: every row here must correspond to an actual `can()`
 * check somewhere in the code (see catalogue.ts). Global, not workspace-scoped — the vocabulary
 * ("what does `issue:create` mean") is the same in every workspace; only which *roles/users* hold
 * it varies per workspace (roles.ts, roleAssignmentModel.ts).
 */
const attributeSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    description: { type: String, required: true },
    scope: { type: String, enum: ["workspace", "team", "project"], required: true },
    system: { type: Boolean, required: true, default: true },
  },
  { versionKey: false },
);

export const AttributeModel = model("Attribute", attributeSchema, "attributes");
