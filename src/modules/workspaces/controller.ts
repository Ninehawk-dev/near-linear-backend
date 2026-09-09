import type { NextFunction, Request, Response } from "express";
import { setAccessTokenCookie } from "../auth";
import { ok } from "../../core/response";
import { createWorkspace, switchWorkspace } from "./service";
import { createWorkspaceInputSchema, switchWorkspaceParamsSchema } from "./validators";

export async function postCreateWorkspace(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = createWorkspaceInputSchema.parse(req.body);
    const actor = req.actor!;
    const result = await createWorkspace(actor.userId, actor.workspaceId, input);
    ok(res, result, 201);
  } catch (err) {
    next(err);
  }
}

export async function postSwitchWorkspace(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = switchWorkspaceParamsSchema.parse(req.params);
    const actor = req.actor!;
    const result = await switchWorkspace({ userId: actor.userId, sessionId: actor.sessionId }, id);
    setAccessTokenCookie(res, result.accessToken);
    ok(res, { workspace: result.workspace });
  } catch (err) {
    next(err);
  }
}
