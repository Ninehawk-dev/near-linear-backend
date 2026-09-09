import { model } from "mongoose";
import { wireSchema } from "../../core/sync-engine/schemaHelpers";

/**
 * frontend/BACKEND_API.md §4.16 — InviteData. Delivering the mail is the server-side part
 * (Phase 11); the pending row itself is real local state on the client.
 */
const inviteSchema = wireSchema({
  email: { type: String, required: true },
  role: { type: String, enum: ["admin", "member", "guest"], required: true },
  invitedById: { type: String, required: true },
  status: { type: String, enum: ["pending", "revoked"], required: true },
  createdAt: { type: String, required: true },
});

inviteSchema.index({ workspaceId: 1, email: 1 });

export const InviteModel = model("Invite", inviteSchema, "invites");
