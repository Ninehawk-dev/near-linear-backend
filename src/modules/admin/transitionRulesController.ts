import type { NextFunction, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { ConflictError, NotFoundError } from "../../core/errors";
import { ok } from "../../core/response";
import { WorkflowTransitionRuleModel } from "../workflow-states";
import { createTransitionRuleSchema, teamIdParamSchema, transitionRuleParamsSchema } from "./validators";

function serializeRule(rule: {
  _id: unknown;
  teamId: string;
  fromCategory: string;
  toCategory: string;
  requiredAttribute?: string | null;
  requiredFields?: string[] | null;
}) {
  return {
    id: String(rule._id),
    teamId: rule.teamId,
    fromCategory: rule.fromCategory,
    toCategory: rule.toCategory,
    requiredAttribute: rule.requiredAttribute,
    requiredFields: rule.requiredFields,
  };
}

/** GET /admin/teams/:id/transition-rules (docs/IMPLEMENTATION_PLAN.md Phase 11, task 5). */
export async function getTransitionRules(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id: teamId } = teamIdParamSchema.parse(req.params);
    const rules = await WorkflowTransitionRuleModel.find({ workspaceId: actor.workspaceId, teamId }).lean();
    ok(res, rules.map(serializeRule));
  } catch (err) {
    next(err);
  }
}

/** POST /admin/teams/:id/transition-rules — no rules for a team means fully permissive (Phase 8). */
export async function postTransitionRule(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id: teamId } = teamIdParamSchema.parse(req.params);
    const input = createTransitionRuleSchema.parse(req.body);

    const existing = await WorkflowTransitionRuleModel.findOne({
      workspaceId: actor.workspaceId,
      teamId,
      fromCategory: input.fromCategory,
      toCategory: input.toCategory,
    }).lean();
    if (existing) {
      throw new ConflictError(`A rule for ${input.fromCategory} → ${input.toCategory} already exists for this team.`);
    }

    const created = await WorkflowTransitionRuleModel.create({
      workspaceId: actor.workspaceId,
      teamId,
      ...input,
    });
    ok(res, serializeRule(created), 201);
  } catch (err) {
    next(err);
  }
}

/** DELETE /admin/teams/:id/transition-rules/:ruleId — deleting every rule for a team makes it fully permissive again. */
export async function deleteTransitionRule(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.actor!;
    const { id: teamId, ruleId } = transitionRuleParamsSchema.parse(req.params);
    if (!isValidObjectId(ruleId)) throw new NotFoundError("Transition rule not found");

    const result = await WorkflowTransitionRuleModel.deleteOne({
      _id: ruleId,
      workspaceId: actor.workspaceId,
      teamId,
    });
    if (result.deletedCount === 0) throw new NotFoundError("Transition rule not found");
    ok(res, { deleted: true });
  } catch (err) {
    next(err);
  }
}
