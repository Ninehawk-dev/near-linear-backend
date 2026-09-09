import { Schema, model } from "mongoose";

/**
 * Phase 11's invite-acceptance secret — server-internal, NOT a wire model. Deliberately separate
 * from `Invite.id`: bootstrap sends every wire model's rows to every workspace member with no
 * per-row authorization filtering (core/sync-engine/bootstrap.ts has no such filter anywhere in
 * this codebase), so `Invite.id` is visible to any existing member, not just the invitee. Reusing
 * it as the accept-link secret would let any member hijack any pending invite. Only the SHA-256
 * hash is stored — mirrors `modules/auth/tokens.ts`'s refresh-token pattern — the raw token exists
 * only in the emailed link.
 */
const inviteTokenSchema = new Schema(
  {
    inviteId: { type: String, required: true, index: true },
    workspaceId: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

export const InviteTokenModel = model("InviteToken", inviteTokenSchema, "invite_tokens");
