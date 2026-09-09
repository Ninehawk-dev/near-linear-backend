import type { Request, Response } from "express";
import { z } from "zod";
import { applyTransactionBatch } from "./applyTransactionBatch";

const transactionSchema = z.object({
  id: z.string(),
  // Not validated against the 5 known kinds, for the same reason as `modelName` below: an
  // unrecognized kind is a *per-transaction* problem (§3.2's table: `Unknown transaction kind
  // "<kind>"`), not an envelope-shape failure — it must become a `rejected` entry via
  // applyTransactionBatch, never a 400 for the whole batch.
  kind: z.string(),
  // Not validated against the 18 known names here — an unknown model name is a *per-transaction*
  // problem (§3.2's table: `Unknown model "<name>"`), not an envelope-shape failure, so it must
  // become a `rejected` entry via applyTransactionBatch, never a 400 for the whole batch.
  modelName: z.string(),
  modelId: z.string(),
  payload: z.record(z.string(), z.unknown()).optional(),
  // Client-only rollback data, serialized because the transaction is serialized whole — ignored
  // server-side (frontend/BACKEND_API.md §3.2).
  changeSnapshot: z.record(z.string(), z.unknown()).optional(),
  batchIndex: z.number(),
  createdAt: z.string(),
  status: z.enum(["queued", "executing", "acked"]),
});

const mutationRequestSchema = z.object({
  clientId: z.string(),
  transactions: z.array(transactionSchema),
});

/**
 * POST /api/sync/mutation (docs/IMPLEMENTATION_PLAN.md Phase 6, task 3/6; frontend/BACKEND_API.md
 * §3.2). The 400 here is for a genuinely malformed *envelope* only — every per-transaction
 * problem goes through applyTransactionBatch's `rejected` map instead, per §3.2's "most important
 * status-code rule": a non-2xx here makes the client retry the whole batch forever.
 */
export async function mutationHandler(req: Request, res: Response): Promise<void> {
  const parsed = mutationRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid MutationRequest", details: parsed.error.issues });
    return;
  }

  const actor = req.actor!;
  const result = await applyTransactionBatch(
    { userId: actor.userId, workspaceId: actor.workspaceId },
    parsed.data.transactions,
  );
  res.status(200).json(result);
}
