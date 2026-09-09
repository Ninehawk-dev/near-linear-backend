import { createHash, randomBytes } from "node:crypto";

/** Opaque 256-bit invite-acceptance token — same shape as auth/tokens.ts's refresh token. */
export function generateInviteToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export const INVITE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
