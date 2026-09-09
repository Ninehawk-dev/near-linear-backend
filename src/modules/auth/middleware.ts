import type { NextFunction, Request, Response } from "express";
import { UnauthorizedError } from "../../core/errors";
import { getAccessTokenCookie } from "./cookies";
import { getActiveSession } from "./service";
import { AccessTokenError, verifyAccessToken } from "./tokens";

export interface Actor {
  userId: string;
  sessionId: string;
  workspaceId: string;
}

declare module "express-serve-static-core" {
  interface Request {
    actor?: Actor;
  }
}

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 3, task 10. Every failure funnels through `UnauthorizedError`
 * (a 401 with a machine-readable `code`) via the central error handler, so the frontend's fetch
 * interceptor (Phase 4) has one consistent shape to react to — specifically, any of these codes
 * means "try POST /auth/refresh, then retry the original request once."
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = getAccessTokenCookie(req);
    if (!token) {
      throw new UnauthorizedError("No access token", "access_token_missing");
    }

    let payload;
    try {
      payload = await verifyAccessToken(token);
    } catch (err) {
      const code = err instanceof AccessTokenError ? err.code : "access_token_invalid";
      throw new UnauthorizedError("Access token verification failed", code);
    }

    const session = await getActiveSession(payload.sid);
    if (!session) {
      throw new UnauthorizedError("Session is no longer active", "session_revoked");
    }

    req.actor = { userId: payload.sub, sessionId: payload.sid, workspaceId: payload.wsid };
    next();
  } catch (err) {
    next(err);
  }
}
