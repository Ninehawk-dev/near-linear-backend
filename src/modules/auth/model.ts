import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 3. Not one of the 18 sync-wire models — an ordinary ObjectId
 * `_id`, no workspace-scoped compound key, since a session's identity is Mongo's own id and
 * sessions are never part of the bootstrap/mutation/delta wire protocol.
 *
 * `previousRefreshTokenHash` is what makes reuse detection possible without a separate history
 * collection: rotating a token overwrites `refreshTokenHash` with the new one and moves the old
 * value here. If a client ever presents a token matching `previousRefreshTokenHash`, that's the
 * *immediately preceding* token being replayed after it was already rotated away — a strong
 * signal of theft — and the whole `refreshTokenFamily` gets revoked (src/modules/auth/service.ts).
 * This only catches reuse of the single most recent rotated-away token, not deeper history; that's
 * a deliberate v1 simplification (see the Phase 3 acceptance criteria this satisfies).
 */
const sessionSchema = new Schema(
  {
    userId: { type: String, required: true, index: true },
    workspaceId: { type: String, required: true },
    refreshTokenHash: { type: String, required: true, index: true },
    previousRefreshTokenHash: { type: String, required: false, index: true },
    refreshTokenFamily: { type: String, required: true, index: true },
    userAgent: { type: String, required: false },
    ip: { type: String, required: false },
    deviceLabel: { type: String, required: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
    lastUsedAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, required: false },
    revokedReason: { type: String, required: false },
  },
  { versionKey: false },
);

// Sliding 30-day (SESSION_TTL_DAYS) expiry — once a session crosses its own expiresAt it can never
// be rotated back to life, so there's no reason to keep the document around after that point.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = model("Session", sessionSchema, "sessions");
