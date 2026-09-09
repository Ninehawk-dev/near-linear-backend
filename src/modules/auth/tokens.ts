import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { env } from "../../config/env";

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes, per docs/IMPLEMENTATION_PLAN.md Phase 3

const secretKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export interface AccessTokenPayload {
  sub: string; // userId
  sid: string; // sessionId
  wsid: string; // active workspaceId
}

export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secretKey);
}

export class AccessTokenError extends Error {
  constructor(
    message: string,
    readonly code: "access_token_missing" | "access_token_invalid" | "access_token_expired",
  ) {
    super(message);
    this.name = "AccessTokenError";
  }
}

export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, secretKey);
    if (
      typeof payload.sub !== "string" ||
      typeof payload.sid !== "string" ||
      typeof payload.wsid !== "string"
    ) {
      throw new AccessTokenError("Access token payload missing sub/sid/wsid", "access_token_invalid");
    }
    return { sub: payload.sub, sid: payload.sid, wsid: payload.wsid };
  } catch (err) {
    if (err instanceof AccessTokenError) throw err;
    const code =
      err instanceof Error && err.name === "JWTExpired" ? "access_token_expired" : "access_token_invalid";
    throw new AccessTokenError("Access token verification failed", code);
  }
}

/** Opaque 256-bit refresh token. Never stored in plaintext — only its SHA-256 hash. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
