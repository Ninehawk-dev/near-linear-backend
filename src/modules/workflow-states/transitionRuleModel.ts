import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 8, task 4 — the opt-in workflow transition engine (a
 * capability beyond the contract, built because the user specifically asked for a task "state
 * engine"). Server-internal, not a wire model. Absent rules for a team = any category to any
 * category is allowed, matching today's fully-permissive frontend exactly — this collection
 * starts empty and stays that way until Phase 11 ships the admin UI to populate it.
 */
const CATEGORIES = ["triage", "backlog", "unstarted", "started", "completed", "canceled"] as const;

const workflowTransitionRuleSchema = new Schema(
  {
    workspaceId: { type: String, required: true, index: true },
    teamId: { type: String, required: true, index: true },
    fromCategory: { type: String, enum: CATEGORIES, required: true },
    toCategory: { type: String, enum: CATEGORIES, required: true },
    /** An attribute (core/authz/catalogue.ts) the actor must hold, on top of the base issue:update grant. */
    requiredAttribute: { type: String, required: false },
    /** Fields that must be present (non-null/undefined) on the issue's row AFTER this update applies. */
    requiredFields: { type: [String], required: false, default: undefined },
  },
  { versionKey: false },
);

workflowTransitionRuleSchema.index(
  { workspaceId: 1, teamId: 1, fromCategory: 1, toCategory: 1 },
  { unique: true },
);

export const WorkflowTransitionRuleModel = model(
  "WorkflowTransitionRule",
  workflowTransitionRuleSchema,
  "workflow_transition_rules",
);
