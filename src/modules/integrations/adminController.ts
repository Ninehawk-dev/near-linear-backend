import type { NextFunction, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { ConflictError, NotFoundError } from "../../core/errors";
import { ok } from "../../core/response";
import { IntegrationConnectionModel } from "./connectionModel";
import { IntegrationRuleModel } from "./ruleModel";
import {
  connectionIdParamSchema,
  createConnectionSchema,
  createRuleSchema,
  ruleParamsSchema,
} from "./validators";

/**
 * Minimal admin CRUD for `integration_connections`/`integration_rules` (docs/IMPLEMENTATION_PLAN.md
 * Phase 12's "out of scope" note: the browser Settings → Integrations UI is a follow-up, but
 * "pointing it at the new /admin-style endpoints" implies these exist). No connection is required
 * for the webhook to work at all — see pipeline.ts's zero-config fallback — this is for a real
 * deployment that wants per-channel routing instead of "everything to the first team."
 */

function serializeConnection(c: {
  _id: unknown;
  provider: string;
  workspaceName: string;
  status: string;
  channels: { id: string; name: string }[];
  connectedAt: Date;
}) {
  return {
    id: String(c._id),
    provider: c.provider,
    workspaceName: c.workspaceName,
    status: c.status,
    channels: c.channels,
    connectedAt: c.connectedAt,
  };
}

export async function getConnections(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const connections = await IntegrationConnectionModel.find({ workspaceId: actor.workspaceId }).lean();
    ok(res, connections.map(serializeConnection));
  } catch (err) {
    next(err);
  }
}

export async function postConnection(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const input = createConnectionSchema.parse(req.body);

    const existing = await IntegrationConnectionModel.findOne({
      provider: input.provider,
      workspaceName: input.workspaceName,
    }).collation({ locale: "en", strength: 2 });
    if (existing) {
      throw new ConflictError(`A ${input.provider} connection for "${input.workspaceName}" already exists.`);
    }

    const created = await IntegrationConnectionModel.create({
      workspaceId: actor.workspaceId,
      provider: input.provider,
      workspaceName: input.workspaceName,
      channels: input.channels,
      status: "connected",
    });
    ok(res, serializeConnection(created), 201);
  } catch (err) {
    next(err);
  }
}

async function loadWorkspaceConnection(workspaceId: string, id: string) {
  if (!isValidObjectId(id)) throw new NotFoundError("Connection not found");
  const connection = await IntegrationConnectionModel.findOne({ _id: id, workspaceId });
  if (!connection) throw new NotFoundError("Connection not found");
  return connection;
}

export async function deleteConnection(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id } = connectionIdParamSchema.parse(req.params);
    const connection = await loadWorkspaceConnection(actor.workspaceId, id);
    await Promise.all([
      IntegrationConnectionModel.deleteOne({ _id: connection._id }),
      IntegrationRuleModel.deleteMany({ connectionId: connection._id }),
    ]);
    ok(res, { deleted: true });
  } catch (err) {
    next(err);
  }
}

function serializeRule(r: {
  _id: unknown;
  connectionId: unknown;
  channelId: string;
  teamId: string;
  triggerMode: string;
  defaultPriority?: number | null;
  defaultLabelIds?: string[] | null;
}) {
  return {
    id: String(r._id),
    connectionId: String(r.connectionId),
    channelId: r.channelId,
    teamId: r.teamId,
    triggerMode: r.triggerMode,
    defaultPriority: r.defaultPriority,
    defaultLabelIds: r.defaultLabelIds,
  };
}

export async function getRules(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id } = connectionIdParamSchema.parse(req.params);
    const connection = await loadWorkspaceConnection(actor.workspaceId, id);
    const rules = await IntegrationRuleModel.find({ connectionId: connection._id }).lean();
    ok(res, rules.map(serializeRule));
  } catch (err) {
    next(err);
  }
}

export async function postRule(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id } = connectionIdParamSchema.parse(req.params);
    const connection = await loadWorkspaceConnection(actor.workspaceId, id);
    const input = createRuleSchema.parse(req.body);

    const existing = await IntegrationRuleModel.findOne({
      connectionId: connection._id,
      channelId: input.channelId,
    }).lean();
    if (existing) {
      throw new ConflictError(`A rule for channel "${input.channelId}" already exists on this connection.`);
    }

    const created = await IntegrationRuleModel.create({
      workspaceId: actor.workspaceId,
      connectionId: connection._id,
      ...input,
    });
    ok(res, serializeRule(created), 201);
  } catch (err) {
    next(err);
  }
}

export async function deleteRule(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id, ruleId } = ruleParamsSchema.parse(req.params);
    const connection = await loadWorkspaceConnection(actor.workspaceId, id);
    if (!isValidObjectId(ruleId)) throw new NotFoundError("Rule not found");

    const result = await IntegrationRuleModel.deleteOne({ _id: ruleId, connectionId: connection._id });
    if (result.deletedCount === 0) throw new NotFoundError("Rule not found");
    ok(res, { deleted: true });
  } catch (err) {
    next(err);
  }
}
