import { randomUUID } from "node:crypto";
import { env } from "../../config/env";
import { applyTransactionBatch } from "../../core/sync-engine/applyTransactionBatch";
import type { TransactionData } from "../../core/sync-engine/wireTypes";
import { IssueModel } from "../issues";
import { TeamModel } from "../teams";
import { UserModel } from "../users";
import { WorkflowStateModel } from "../workflow-states";
import type { Priority } from "./shared";

/** A failure the caller turns into a pipeline `ignored` reason — never a 500 (§7.2's response table). */
export class IntegrationPipelineError extends Error {}

/**
 * The account writes are attributed to (docs/IMPLEMENTATION_PLAN.md Phase 12, task 5) — mirrors
 * `frontend/src/server/mcp/tools.ts#resolveActor`'s pattern with its own env var
 * (`INTEGRATIONS_ACTOR` rather than `MCP_ACTOR` — Phase 13 may want a different bot identity).
 * Falls back to the workspace's first member. The bot user needs a real role assignment granting
 * `issue:create` (e.g. the `member` system role) — this is an operational setup step, not
 * something this function can (or should) grant itself.
 */
async function resolveActor(workspaceId: string): Promise<{ id: string }> {
  const hint = env.INTEGRATIONS_ACTOR;
  if (hint !== undefined && hint !== "") {
    const byIdOrEmail = await UserModel.findOne({
      workspaceId,
      $or: [{ id: hint }, { email: hint }, { displayName: hint }],
    }).lean<{ id: string } | null>();
    if (byIdOrEmail) return byIdOrEmail;
  }
  const first = await UserModel.findOne({ workspaceId }).lean<{ id: string } | null>();
  if (!first) {
    throw new IntegrationPipelineError(
      "This workspace has no members, so there is nobody to attribute the write to",
    );
  }
  return first;
}

/** First backlog-category state, else the first state — the state a new issue lands in. */
async function defaultStateFor(
  workspaceId: string,
  teamId: string,
): Promise<{ id: string; name: string }> {
  const states = await WorkflowStateModel.find({ workspaceId, teamId })
    .sort({ position: 1 })
    .lean<{ id: string; name: string; category: string }[]>();
  const state = states.find((s) => s.category === "backlog") ?? states[0];
  if (!state) throw new IntegrationPipelineError("That team has no workflow states");
  return state;
}

/** Insert above the state's current top row (ascending sortOrder), matching the MCP/chat reference. */
async function topSortOrder(workspaceId: string, stateId: string): Promise<number> {
  const top = await IssueModel.findOne({ workspaceId, stateId })
    .sort({ sortOrder: 1 })
    .lean<{ sortOrder: number } | null>();
  return top ? top.sortOrder - 1 : 1000;
}

export interface CreateIssueFromInboundInput {
  workspaceId: string;
  teamId: string;
  title: string;
  description: string;
  priority: Priority;
  assignSelf: boolean;
  /** Already-resolved Label ids (IntegrationRule.defaultLabelIds) — see ruleModel.ts's doc comment. */
  labelIds: readonly string[];
}

/**
 * The chat pipeline's issue-minting step (docs/IMPLEMENTATION_PLAN.md Phase 12, task 5) — a `create
 * Issue` + `create Activity{type:"created"}` pair through the same `applyTransactionBatch` every
 * other write goes through, so numbering (Phase 8's `issueBeforeApply`), the real-time SSE fan-out,
 * and authorization (the bot actor must hold `issue:create`) all apply exactly as they would to a
 * browser client's write. `identifier`/`number` here are placeholders — Phase 8's hook always
 * reallocates them from the team's real counter, same as every other create path in this codebase.
 */
export async function createIssueFromInbound(input: CreateIssueFromInboundInput): Promise<{
  identifier: string;
}> {
  const team = await TeamModel.findOne({ workspaceId: input.workspaceId, id: input.teamId }).lean<{
    id: string;
    name: string;
  } | null>();
  if (!team) throw new IntegrationPipelineError("Routed team no longer exists");

  const actor = await resolveActor(input.workspaceId);
  const state = await defaultStateFor(input.workspaceId, team.id);
  const sortOrder = await topSortOrder(input.workspaceId, state.id);

  const issueId = randomUUID();
  const activityId = randomUUID();
  const now = new Date().toISOString();

  const transactions: TransactionData[] = [
    {
      id: randomUUID(),
      kind: "create",
      modelName: "Issue",
      modelId: issueId,
      payload: {
        id: issueId,
        identifier: "PENDING-0",
        number: 0,
        teamId: team.id,
        title: input.title,
        ...(input.description !== "" ? { description: input.description } : {}),
        stateId: state.id,
        priority: input.priority,
        // Overwritten by `identityFields: ["creatorId"]` regardless — required by the zod schema
        // before that override ever runs, same reason "PENDING-0"/0 are placeholders above.
        creatorId: actor.id,
        ...(input.assignSelf ? { assigneeId: actor.id } : {}),
        labelIds: [...input.labelIds],
        subscriberIds: [actor.id],
        sortOrder,
        createdAt: now,
        updatedAt: now,
      },
      batchIndex: 0,
      createdAt: now,
      status: "executing",
    },
    {
      id: randomUUID(),
      kind: "create",
      modelName: "Activity",
      modelId: activityId,
      // `actorId` is overwritten by `identityFields: ["actorId"]` regardless — required by the
      // zod schema before that override ever runs.
      payload: { id: activityId, issueId, actorId: actor.id, type: "created", createdAt: now },
      batchIndex: 1,
      createdAt: now,
      status: "executing",
    },
  ];

  const result = await applyTransactionBatch({ userId: actor.id, workspaceId: input.workspaceId }, transactions);
  if (!result.ok) {
    const [reason] = Object.values(result.rejected ?? {});
    throw new IntegrationPipelineError(reason ?? "Could not create the issue");
  }

  const created = await IssueModel.findOne({ workspaceId: input.workspaceId, id: issueId }).lean<{
    identifier: string;
  } | null>();
  if (!created) throw new IntegrationPipelineError("Could not create the issue");
  return { identifier: created.identifier };
}
