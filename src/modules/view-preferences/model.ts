import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/**
 * frontend/BACKEND_API.md §4.14 — ViewPreferenceData. `_id` is `${userId}:${viewKey}`
 * (frontend/src/lib/issues/viewPrefs.ts:59) — upserted by the client (create if missing, update
 * if present), so the primary key already gives us the uniqueness we need; no extra index.
 */
const viewPreferenceSchema = wireSchema({
  userId: { type: String, required: true },
  viewKey: { type: String, required: true }, // e.g. "team/TRENDZO/all"
  layout: { type: String, enum: ["list", "board"], required: true },
  grouping: { type: String, required: true },
  subGrouping: { type: String, required: true },
  ordering: { type: String, required: true },
  showSubIssues: { type: Boolean, required: true },
  showEmptyGroups: { type: Boolean, required: true },
  completedFilter: { type: String, required: true },
  displayProperties: { type: [String], required: true },
  // default: undefined suppresses Mongoose's automatic `[]` default for array paths (§4.0).
  hiddenColumnIds: { type: [String], required: false, default: undefined },
  nestedSubIssues: { type: Boolean, required: false },
  showSnoozed: { type: Boolean, required: false },
  showRead: { type: Boolean, required: false },
});

export const ViewPreferenceModel = model("ViewPreference", viewPreferenceSchema, "view_preferences");
