import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 12, task 3 — server-internal. Mirrors the browser's
 * `RoutingRule` shape (frontend/src/lib/integrations/shared.ts) now that it's DB-backed instead of
 * `localStorage`: one rule belongs to one connection, `channelId: "*"` is the catch-all. Unlike the
 * old `INTEGRATIONS_RULES` env var (a flat list with its own provider/workspace wildcards), a rule
 * is scoped to a connection that already pins provider+workspaceName — the connection lookup does
 * that matching now (§7.4 step 1, genuinely implemented here instead of skipped).
 */
const integrationRuleSchema = new Schema(
  {
    workspaceId: { type: String, required: true, index: true },
    connectionId: { type: Schema.Types.ObjectId, ref: "IntegrationConnection", required: true, index: true },
    /** A concrete channel id, or "*" = any channel of the connection. */
    channelId: { type: String, required: true },
    teamId: { type: String, required: true },
    triggerMode: { type: String, enum: ["mention", "command", "all"], required: true, default: "command" },
    defaultPriority: { type: Number, enum: [0, 1, 2, 3, 4], required: false },
    /** Already-resolved Label ids (unlike the env-var rule's label NAMES) — see hooks.ts's doc comment. */
    defaultLabelIds: { type: [String], required: false, default: undefined },
  },
  { versionKey: false },
);

integrationRuleSchema.index({ connectionId: 1, channelId: 1 }, { unique: true });

export const IntegrationRuleModel = model("IntegrationRule", integrationRuleSchema, "integration_rules");
