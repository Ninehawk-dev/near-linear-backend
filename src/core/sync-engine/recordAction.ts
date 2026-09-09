import { nextWorkspaceSyncId } from "./counters";
import { SyncActionModel } from "./models";
import type { ModelName, SyncActionType } from "./wireTypes";

/**
 * Split out of applyTransactionBatch.ts (Phase 15) so cascade.ts can record dependent-row deltas
 * without an import cycle — every write path (mutation route, invites/service.ts, cascade.ts)
 * shares this one function so a sync id is never handed out except through here.
 */
export async function recordAction(
  workspaceId: string,
  modelName: ModelName,
  modelId: string,
  action: SyncActionType,
  data: (Record<string, unknown> & { id: string }) | undefined,
): Promise<number> {
  const syncId = await nextWorkspaceSyncId(workspaceId);
  await SyncActionModel.create({
    workspaceId,
    syncId,
    modelName,
    modelId,
    action,
    data,
    createdAt: new Date().toISOString(),
  });
  return syncId;
}
