import { getSoleWorkspaceOrThrow } from "../auth/emailPasswordAuth";
import { TeamModel } from "../teams";
import { IntegrationConnectionModel } from "./connectionModel";
import { createIssueFromInbound, IntegrationPipelineError } from "./issueCreation";
import { IntegrationMessageModel } from "./messageModel";
import { IntegrationRuleModel } from "./ruleModel";
import {
  clampPriority,
  describeTask,
  extractTask,
  provenanceFooter,
  triggerRejection,
  type IntegrationProvider,
  type Priority,
  type TriggerMode,
} from "./shared";
import type { InboundMessage } from "./validators";

export interface PipelineResult {
  accepted: true;
  identifier?: string;
  ignored?: string;
  duplicate?: true;
}

interface Route {
  workspaceId: string;
  teamId: string;
  triggerMode: TriggerMode;
  defaultPriority?: number;
  defaultLabelIds: string[];
}

/**
 * Resolve which backend workspace/team/trigger-mode an inbound message routes to
 * (docs/IMPLEMENTATION_PLAN.md Phase 12, tasks 3+5). Two paths:
 *
 *  - A real `IntegrationConnection` exists for `(provider, workspaceName)` — genuinely implements
 *    frontend/BACKEND_API.md §7.4 steps 1-3 (resolve connection, resolve channel, resolve rule),
 *    which the reference implementation explicitly skips ("the server has no connection registry
 *    today") because task 3 is what gives this backend one.
 *  - No connection exists — the zero-config default the wire contract itself relies on (§7.3a:
 *    "Unset, one built-in rule applies: every channel → the workspace's first team, trigger
 *    `command`") so the documented curl example keeps working with no setup at all. Since this
 *    backend is multi-workspace (unlike the reference's single in-memory store), "the workspace"
 *    here is the one demo workspace `emailPasswordAuth.getSoleWorkspaceOrThrow` already resolves
 *    signup to — the same single-tenant assumption this codebase already leans on elsewhere.
 */
async function resolveRoute(message: InboundMessage): Promise<Route | { ignored: string }> {
  const connection = await IntegrationConnectionModel.findOne({
    provider: message.provider,
    workspaceName: message.workspaceName,
  })
    .collation({ locale: "en", strength: 2 })
    .lean<{
      _id: unknown;
      workspaceId: string;
      status: string;
      channels: { id: string; name: string }[];
    } | null>();

  if (connection) {
    if (connection.status !== "connected") {
      return { ignored: `${PROVIDER_LABEL[message.provider]} workspace is disconnected` };
    }
    const needle = message.channel.trim().toLowerCase();
    const channel = connection.channels.find(
      (c) => c.id.toLowerCase() === needle || c.name.toLowerCase() === needle,
    );
    if (!channel) return { ignored: `Unknown channel for ${message.workspaceName}` };

    const rule =
      (await IntegrationRuleModel.findOne({ connectionId: connection._id, channelId: channel.id }).lean<{
        teamId: string;
        triggerMode: TriggerMode;
        defaultPriority?: number;
        defaultLabelIds?: string[];
      } | null>()) ??
      (await IntegrationRuleModel.findOne({ connectionId: connection._id, channelId: "*" }).lean<{
        teamId: string;
        triggerMode: TriggerMode;
        defaultPriority?: number;
        defaultLabelIds?: string[];
      } | null>());
    if (!rule) return { ignored: `No routing rule for #${channel.name}` };

    return {
      workspaceId: connection.workspaceId,
      teamId: rule.teamId,
      triggerMode: rule.triggerMode,
      defaultPriority: rule.defaultPriority,
      defaultLabelIds: rule.defaultLabelIds ?? [],
    };
  }

  // No connection configured — the built-in zero-config default.
  let workspaceId: string;
  try {
    workspaceId = (await getSoleWorkspaceOrThrow()).id;
  } catch {
    return { ignored: "No workspace configured for this provider — connect it first" };
  }
  const team = await TeamModel.findOne({ workspaceId }).sort({ sortOrder: 1 }).lean<{ id: string } | null>();
  if (!team) return { ignored: "This workspace has no teams" };

  return { workspaceId, teamId: team.id, triggerMode: "command", defaultLabelIds: [] };
}

const PROVIDER_LABEL: Record<IntegrationProvider, string> = { slack: "Slack", msteams: "Microsoft Teams" };

function isIgnored(route: Route | { ignored: string }): route is { ignored: string } {
  return "ignored" in route;
}

/** Records the outcome for idempotency (task 4) when the message carried a `messageId`. */
async function remember(provider: IntegrationProvider, messageId: string | undefined, identifier: string | undefined) {
  if (messageId === undefined) return;
  await IntegrationMessageModel.updateOne(
    { provider, messageId },
    { $set: { ...(identifier !== undefined ? { identifier } : {}), processedAt: new Date() } },
    { upsert: true },
  );
}

/**
 * The full pipeline (docs/IMPLEMENTATION_PLAN.md Phase 12) — frontend/BACKEND_API.md §7.4's steps,
 * minus steps 2/7 where the reference explicitly leaves them browser-only (this backend implements
 * step 2 for real when a connection exists; step 7's activity log has no equivalent here — the
 * response body IS the outcome record, same as the reference for a server route).
 */
export async function processInboundMessage(message: InboundMessage): Promise<PipelineResult> {
  if (message.messageId !== undefined) {
    const existing = await IntegrationMessageModel.findOne({
      provider: message.provider,
      messageId: message.messageId,
    }).lean<{ identifier?: string } | null>();
    if (existing) {
      return { accepted: true, duplicate: true, ...(existing.identifier ? { identifier: existing.identifier } : {}) };
    }
  }

  const finish = async (body: Omit<PipelineResult, "accepted">): Promise<PipelineResult> => {
    await remember(message.provider, message.messageId, body.identifier);
    return { accepted: true, ...body };
  };

  const route = await resolveRoute(message);
  if (isIgnored(route)) return finish({ ignored: route.ignored });

  const text = message.text.trim();
  const rejection = triggerRejection(route.triggerMode, text);
  if (rejection !== undefined) return finish({ ignored: rejection });

  const task = extractTask(text, route.triggerMode);
  if (task === undefined) return finish({ ignored: "No text left to use as a title" });

  const author = message.author.trim() === "" ? "unknown" : message.author.trim();
  const description = describeTask(task.body, provenanceFooter(message.provider, message.channel, author));

  try {
    const issue = await createIssueFromInbound({
      workspaceId: route.workspaceId,
      teamId: route.teamId,
      title: task.title,
      description,
      priority: (task.priority ?? clampPriority(route.defaultPriority) ?? 0) as Priority,
      assignSelf: task.assignSelf,
      labelIds: route.defaultLabelIds,
    });
    return finish({ identifier: issue.identifier });
  } catch (err) {
    const reason = err instanceof IntegrationPipelineError ? err.message : "Could not create the issue";
    return finish({ ignored: reason });
  }
}
