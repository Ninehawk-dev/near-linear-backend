import { randomUUID } from "node:crypto";
import type { HookContext } from "../../core/sync-engine/registry";
import { ActivityModel } from "../activities";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 10, task 2: emit a `commented` Activity whenever a Comment is
 * created — the same pattern `frontend/src/server/mcp/tools.ts`'s `add_comment` tool already uses
 * (a `commented` Activity with no `from`/`to`, attributed to the comment's author).
 */
export async function commentAfterApply(ctx: HookContext): Promise<void> {
  if (ctx.kind !== "create") return;

  await ActivityModel.create({
    id: randomUUID(),
    workspaceId: ctx.actor.workspaceId,
    issueId: ctx.data.issueId,
    actorId: ctx.actor.userId,
    type: "commented",
    createdAt: new Date().toISOString(),
  });
}
