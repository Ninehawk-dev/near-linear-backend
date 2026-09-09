import { Schema, model } from "mongoose";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 12, task 4 — durable idempotency, replacing the reference
 * implementation's in-memory 1000-entry map (which only survives one process). A real unique index
 * on `(provider, messageId)` means a repeat delivery returns `duplicate: true` correctly even
 * across restarts or multiple backend instances, per frontend/BACKEND_API.md §7.5's own guidance
 * for a real deployment. `identifier` is absent when the message was processed but ignored (no
 * issue created) — a repeat then still reports `duplicate: true` with no `identifier`, matching the
 * reference's `null` case.
 */
const integrationMessageSchema = new Schema(
  {
    provider: { type: String, enum: ["slack", "msteams"], required: true },
    messageId: { type: String, required: true },
    identifier: { type: String, required: false },
    processedAt: { type: Date, required: true, default: () => new Date() },
  },
  { versionKey: false },
);

integrationMessageSchema.index({ provider: 1, messageId: 1 }, { unique: true });

export const IntegrationMessageModel = model(
  "IntegrationMessage",
  integrationMessageSchema,
  "integration_messages",
);
