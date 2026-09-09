import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../errors";
import { can, getEffectiveAttributes, type CanContext } from "./can";

/**
 * REST-endpoint authorization (Phase 11's admin module is the first real consumer). Requires
 * `requireAuth` to have already run (needs `req.actor`). Normal HTTP semantics apply here — unlike
 * the sync-engine mutation path (Phase 6), which must never return 403 and instead puts a message
 * in `rejected` (§8.1 item 3) using `can()`/`getEffectiveAttributes` directly, not this middleware.
 */
export function authorize(attributeKey: string, resolveContext?: (req: Request) => CanContext) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const actor = req.actor!;
      const effective = await getEffectiveAttributes(actor.userId, actor.workspaceId);
      const context = resolveContext ? resolveContext(req) : {};
      if (!can(actor.userId, effective, attributeKey, context)) {
        throw new ForbiddenError(`Missing required attribute: ${attributeKey}`);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
