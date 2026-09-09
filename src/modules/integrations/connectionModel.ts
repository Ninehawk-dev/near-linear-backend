import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 12, task 3 — server-internal, NOT a wire model. Replaces the
 * browser's `localStorage` connection registry (frontend/BACKEND_API.md §7.4 step 1). Unlike the
 * reference implementation (a single in-memory `ServerSyncStore`), this backend is genuinely
 * multi-workspace, so `{provider, workspaceName}` is globally unique — a provider tenant is
 * installed once, into exactly one backend workspace — and the webhook uses that lookup to learn
 * *which* backend workspace an inbound message belongs to before it ever sees a session.
 */
const integrationChannelSchema = new Schema(
  { id: { type: String, required: true }, name: { type: String, required: true } },
  { _id: false },
);

const integrationConnectionSchema = new Schema(
  {
    workspaceId: { type: String, required: true, index: true },
    provider: { type: String, enum: ["slack", "msteams"], required: true },
    /** Provider-side workspace/tenant name (case-insensitive match at lookup time). */
    workspaceName: { type: String, required: true },
    status: { type: String, enum: ["connected", "disconnected"], required: true, default: "connected" },
    channels: { type: [integrationChannelSchema], required: true, default: [] },
    connectedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

integrationConnectionSchema.index(
  { provider: 1, workspaceName: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);

export const IntegrationConnectionModel = model(
  "IntegrationConnection",
  integrationConnectionSchema,
  "integration_connections",
);
