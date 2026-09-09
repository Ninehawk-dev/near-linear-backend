import type { NextFunction, Request, Response } from "express";
import { assignSystemRole } from "../../core/authz";
import { NotFoundError } from "../../core/errors";
import { ok } from "../../core/response";
import { UserModel } from "../users";
import { WorkspaceMembershipModel } from "../workspaces/membershipModel";
import { pendingMembersQuerySchema, userIdParamSchema } from "./validators";

/** GET /admin/members?status=pending (docs/IMPLEMENTATION_PLAN.md Phase 11, task 3). */
export async function getMembers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { status } = pendingMembersQuerySchema.parse(req.query);

    const memberships = await WorkspaceMembershipModel.find({
      workspaceId: actor.workspaceId,
      ...(status ? { status } : {}),
    })
      .sort({ joinedAt: -1 })
      .lean();

    const users = await UserModel.find({
      workspaceId: actor.workspaceId,
      id: { $in: memberships.map((m) => m.userId) },
    }).lean();
    const userById = new Map(users.map((u) => [u.id, u]));

    ok(
      res,
      memberships.map((m) => ({
        userId: m.userId,
        status: m.status,
        joinedAt: m.joinedAt,
        user: userById.has(m.userId)
          ? {
              email: userById.get(m.userId)!.email,
              displayName: userById.get(m.userId)!.displayName,
              initials: userById.get(m.userId)!.initials,
              avatarColor: userById.get(m.userId)!.avatarColor,
            }
          : null,
      })),
    );
  } catch (err) {
    next(err);
  }
}

/** POST /admin/members/:id/approve — defaults the approved role to "member". */
export async function postApproveMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id: userId } = userIdParamSchema.parse(req.params);
    const role = req.body?.role === "admin" || req.body?.role === "guest" ? req.body.role : "member";

    const membership = await WorkspaceMembershipModel.findOne({ userId, workspaceId: actor.workspaceId });
    if (!membership) throw new NotFoundError("No pending membership found for that user");

    membership.status = "active";
    await membership.save();
    await assignSystemRole(userId, actor.workspaceId, role);
    await UserModel.updateOne({ id: userId, workspaceId: actor.workspaceId }, { $set: { role } });

    ok(res, { userId, status: "active", role });
  } catch (err) {
    next(err);
  }
}

/** POST /admin/members/:id/reject — soft state, mirrors Invite's pending/revoked pattern; nothing is deleted. */
export async function postRejectMember(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id: userId } = userIdParamSchema.parse(req.params);

    const membership = await WorkspaceMembershipModel.findOne({ userId, workspaceId: actor.workspaceId });
    if (!membership) throw new NotFoundError("No pending membership found for that user");

    membership.status = "rejected";
    await membership.save();

    ok(res, { userId, status: "rejected" });
  } catch (err) {
    next(err);
  }
}
