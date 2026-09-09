import { randomUUID } from "node:crypto";
import { UnauthorizedError } from "../../core/errors";
import { env } from "../../config/env";
import { deviceLabelFromUserAgent } from "./deviceLabel";
import { SessionModel } from "./model";
import {
  generateRefreshToken,
  hashRefreshToken,
  signAccessToken,
  type AccessTokenPayload,
} from "./tokens";

export interface RequestContext {
  userAgent?: string;
  ip?: string;
}

export interface IssuedTokens {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
}

function sessionTtlExpiry(): Date {
  return new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Creates a brand-new session — the thing a login method (Phase 3b) calls once it has decided who
 * the user is. Nothing in this phase exposes this over HTTP directly; it's exercised by tests the
 * same way Phase 3b's login handlers will call it.
 */
export async function createSession(
  userId: string,
  workspaceId: string,
  ctx: RequestContext = {},
): Promise<IssuedTokens> {
  const refreshToken = generateRefreshToken();
  const expiresAt = sessionTtlExpiry();

  const doc = await SessionModel.create({
    userId,
    workspaceId,
    refreshTokenHash: hashRefreshToken(refreshToken),
    refreshTokenFamily: randomUUID(),
    userAgent: ctx.userAgent,
    ip: ctx.ip,
    deviceLabel: deviceLabelFromUserAgent(ctx.userAgent),
    expiresAt,
  });

  const accessToken = await signAccessToken({
    sub: userId,
    sid: doc._id.toString(),
    wsid: workspaceId,
  });

  return { sessionId: doc._id.toString(), accessToken, refreshToken, expiresAt };
}

/**
 * Validates + rotates a refresh token (docs/IMPLEMENTATION_PLAN.md Phase 3, task 4). Three
 * outcomes: (1) the token is the session's current one -> rotate and issue new tokens; (2) the
 * token matches a session's `previousRefreshTokenHash` -> this exact token was already rotated
 * away and is being replayed, which is a theft signal -> revoke the whole family and refuse; (3)
 * the token matches nothing live -> generic invalid-token refusal.
 */
export async function rotateRefreshToken(
  presentedToken: string,
  ctx: RequestContext = {},
): Promise<IssuedTokens> {
  const presentedHash = hashRefreshToken(presentedToken);
  const now = new Date();

  const current = await SessionModel.findOne({
    refreshTokenHash: presentedHash,
    revokedAt: { $exists: false },
    expiresAt: { $gt: now },
  });

  if (current) {
    const refreshToken = generateRefreshToken();
    const expiresAt = sessionTtlExpiry();

    current.previousRefreshTokenHash = current.refreshTokenHash;
    current.refreshTokenHash = hashRefreshToken(refreshToken);
    current.lastUsedAt = now;
    current.expiresAt = expiresAt;
    if (ctx.userAgent) current.userAgent = ctx.userAgent;
    if (ctx.ip) current.ip = ctx.ip;
    await current.save();

    const accessToken = await signAccessToken({
      sub: current.userId,
      sid: current._id.toString(),
      wsid: current.workspaceId,
    });

    return { sessionId: current._id.toString(), accessToken, refreshToken, expiresAt };
  }

  const replayed = await SessionModel.findOne({ previousRefreshTokenHash: presentedHash });
  if (replayed) {
    await SessionModel.updateMany(
      { refreshTokenFamily: replayed.refreshTokenFamily, revokedAt: { $exists: false } },
      { $set: { revokedAt: now, revokedReason: "refresh token reuse detected" } },
    );
    throw new UnauthorizedError(
      "Refresh token reuse detected — every session in this family has been revoked. Please log in again.",
      "refresh_token_reused",
    );
  }

  throw new UnauthorizedError("Invalid refresh token", "refresh_token_invalid");
}

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 7, task 3: switching workspace re-issues the session with a
 * new `activeWorkspaceId` rather than creating a brand-new session document — it's still the same
 * device/browser session (Settings -> Security's session list shouldn't gain a row just because
 * the user switched workspaces), only the JWT's `wsid` claim changes, which means a new signature
 * (JWTs are immutable once signed). The refresh token/family is untouched.
 */
export async function reissueAccessTokenForWorkspace(
  sessionId: string,
  userId: string,
  workspaceId: string,
): Promise<string> {
  const session = await getActiveSession(sessionId);
  if (!session || session.userId !== userId) {
    throw new UnauthorizedError("Session is no longer active", "session_revoked");
  }
  session.workspaceId = workspaceId;
  await session.save();
  return signAccessToken({ sub: userId, sid: sessionId, wsid: workspaceId });
}

export async function findSessionByRefreshToken(token: string) {
  const hash = hashRefreshToken(token);
  return SessionModel.findOne({ refreshTokenHash: hash });
}

export async function getActiveSession(sessionId: string) {
  return SessionModel.findOne({
    _id: sessionId,
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  });
}

export async function revokeSession(sessionId: string, reason: string): Promise<void> {
  await SessionModel.updateOne(
    { _id: sessionId, revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

export async function revokeAllSessions(
  userId: string,
  reason: string,
  exceptSessionId?: string,
): Promise<void> {
  await SessionModel.updateMany(
    {
      userId,
      revokedAt: { $exists: false },
      ...(exceptSessionId ? { _id: { $ne: exceptSessionId } } : {}),
    },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
  );
}

export interface SessionSummary {
  id: string;
  deviceLabel: string;
  ip?: string;
  createdAt: Date;
  lastUsedAt: Date;
  isCurrent: boolean;
}

export async function listActiveSessions(
  userId: string,
  currentSessionId: string,
): Promise<SessionSummary[]> {
  const docs = await SessionModel.find({
    userId,
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastUsedAt: -1 })
    .lean();

  return docs.map((d) => ({
    id: d._id.toString(),
    deviceLabel: d.deviceLabel,
    ip: d.ip ?? undefined,
    createdAt: d.createdAt,
    lastUsedAt: d.lastUsedAt,
    isCurrent: d._id.toString() === currentSessionId,
  }));
}

export type { AccessTokenPayload };
