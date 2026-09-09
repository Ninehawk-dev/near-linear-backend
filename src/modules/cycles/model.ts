import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/** frontend/BACKEND_API.md §4.18 — CycleData. No client write path exists today; a cycle is active while startsAt <= now < endsAt. */
const cycleSchema = wireSchema({
  teamId: { type: String, required: true },
  number: { type: Number, required: true }, // sequential per team
  name: { type: String, required: false }, // falls back to "Cycle {number}" client-side
  startsAt: { type: String, required: true },
  endsAt: { type: String, required: true },
  cooldownEndsAt: { type: String, required: false },
});

cycleSchema.index({ workspaceId: 1, teamId: 1, number: 1 }, { unique: true });

export const CycleModel = model("Cycle", cycleSchema, "cycles");
