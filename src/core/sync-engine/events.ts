import type { Request, Response } from "express";
import { logger } from "../logger";
import { SyncActionModel, WorkspaceCounterModel } from "./models";
import { SCHEMA_VERSION } from "./wireTypes";

const HEARTBEAT_MS = 25_000;

interface SyncActionDoc {
  workspaceId: string;
  syncId: number;
  modelName: string;
  modelId: string;
  action: string;
  data?: Record<string, unknown>;
}

/**
 * GET /api/sync/events?since=<id> (docs/IMPLEMENTATION_PLAN.md Phase 6, task 5;
 * frontend/BACKEND_API.md §3.3). The whole point of building this on MongoDB Change Streams
 * instead of an in-process EventEmitter (what the reference mock does) is that it's correct from
 * day one under horizontal scaling — a write handled by *any* backend instance reaches every SSE
 * subscriber on *every* instance, because they're all watching the same durable collection, not
 * each other's memory.
 */
export async function eventsHandler(req: Request, res: Response): Promise<void> {
  const actor = req.actor!;
  const sinceRaw = req.query.since;
  const since = typeof sinceRaw === "string" && Number.isFinite(Number(sinceRaw)) ? Number(sinceRaw) : 0;

  // Subscribe BEFORE replaying, and buffer everything that arrives live until the replay query
  // finishes — an async replay could otherwise let a live action overtake older replayed ones,
  // and the client drops any action delivered out of order forever (§3.3 production note).
  const changeStream = SyncActionModel.watch(
    [{ $match: { operationType: "insert", "fullDocument.workspaceId": actor.workspaceId } }],
  );

  let replaying = true;
  const liveBuffer: SyncActionDoc[] = [];
  const emittedSyncIds = new Set<number>();

  changeStream.on("error", (err) => {
    logger.error({ err, workspaceId: actor.workspaceId }, "Sync events change stream error");
  });
  changeStream.on(
    "change",
    (change: { fullDocument?: SyncActionDoc }) => {
      if (!change.fullDocument) return;
      if (replaying) liveBuffer.push(change.fullDocument);
      else emitAction(change.fullDocument);
    },
  );

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // matters behind nginx
  res.flushHeaders();

  function writeEvent(event: string, data: unknown): void {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  function emitAction(doc: SyncActionDoc): void {
    if (emittedSyncIds.has(doc.syncId)) return; // de-dupe replay vs. buffered-live overlap
    emittedSyncIds.add(doc.syncId);
    writeEvent("action", {
      id: doc.syncId,
      modelName: doc.modelName,
      modelId: doc.modelId,
      action: doc.action,
      ...(doc.data !== undefined ? { data: doc.data } : {}),
    });
  }

  // Sent immediately on connect (§3.3 item 1) — the client doesn't consume it today, per the
  // contract, but it's part of the documented wire shape.
  const currentCounter = await WorkspaceCounterModel.findById(actor.workspaceId).lean();
  writeEvent("handshake", { lastSyncId: currentCounter?.lastSyncId ?? 0, schemaVersion: SCHEMA_VERSION });

  // Replay every logged action after `since`, oldest first, from the durable collection — not
  // memory, unlike the reference mock's capped ring buffer.
  const replayRows = await SyncActionModel.find({ workspaceId: actor.workspaceId, syncId: { $gt: since } })
    .sort({ syncId: 1 })
    .lean<SyncActionDoc[]>();
  for (const row of replayRows) emitAction(row);

  // Flush whatever arrived live during the replay query, then switch to emitting live directly.
  replaying = false;
  for (const doc of liveBuffer) emitAction(doc);
  liveBuffer.length = 0;

  const heartbeat = setInterval(() => {
    res.write(`: heartbeat ${Date.now()}\n\n`);
  }, HEARTBEAT_MS);

  const cleanup = (): void => {
    clearInterval(heartbeat);
    changeStream.close().catch((err: unknown) => {
      logger.error({ err, workspaceId: actor.workspaceId }, "Failed to close sync events change stream");
    });
  };
  req.on("close", cleanup);
}
