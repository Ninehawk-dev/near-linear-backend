import type { NextFunction, Request, Response } from "express";
import { ForbiddenError } from "../../core/errors";
import { WorkspaceMembershipModel } from "./membershipModel";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 11, task 3 — blocks the actual app data (sync bootstrap/
 * mutation/events) for a `pending`/`rejected`/`removed` membership. A MISSING membership row is
 * treated as active, not blocked: every user created before this phase (every seed fixture, every
 * disposable test user across Phases 0-10, and any signup where `signupApprovalRequired` was never
 * turned on) has no `WorkspaceMembership` row at all, and none of that is meant to suddenly lose
 * access. Only a row that explicitly says "not active" blocks anything.
 */
export async function requireActiveMembership(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!; // requireAuth guarantees this
    const membership = await WorkspaceMembershipModel.findOne({
      userId: actor.userId,
      workspaceId: actor.workspaceId,
    }).lean<{ status: string } | null>();

    if (membership && membership.status !== "active") {
      throw new ForbiddenError(
        membership.status === "pending"
          ? "Your membership in this workspace is awaiting admin approval."
          : "You no longer have access to this workspace.",
      );
    }
    next();
  } catch (err) {
    next(err);
  }
}
