import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";
import { resourceLinkSchema } from "../../core/sync-engine/sharedSchemas";

/** frontend/BACKEND_API.md §4.3 — TeamData. `issueCounter` is server-owned (Phase 8 makes allocation atomic). */
const teamSchema = wireSchema({
  key: { type: String, required: true }, // e.g. "TRENDZO" — lookup is case-insensitive
  name: { type: String, required: true },
  icon: { type: String, required: true },
  color: { type: String, required: true },
  sortOrder: { type: Number, required: true },
  cyclesEnabled: { type: Boolean, required: true },
  triageEnabled: { type: Boolean, required: true },
  issueCounter: { type: Number, required: true },
  // `default: undefined` on every optional array below suppresses Mongoose's automatic `[]`
  // default for array paths — without it, an absent optional array would materialize as an
  // empty array on read, violating §4.0's "optional = simply absent from the JSON" rule.
  memberIds: { type: [String], required: false, default: undefined }, // absent = everyone is a member
  description: { type: String, required: false }, // SCHEMA_VERSION 7
  resources: { type: [resourceLinkSchema], required: false, default: undefined }, // SCHEMA_VERSION 7
  notifySubscriberIds: { type: [String], required: false, default: undefined }, // SCHEMA_VERSION 7
});

// Case-insensitive per frontend/src/lib/data/store.ts:teamByKey.
teamSchema.index(
  { workspaceId: 1, key: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);

export const TeamModel = model("Team", teamSchema, "teams");
