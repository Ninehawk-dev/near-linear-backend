import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import { IssueModel } from "../src/modules/issues";

/**
 * Phase 6 acceptance tests for GET /api/sync/events (docs/IMPLEMENTATION_PLAN.md): live delivery
 * via a real MongoDB Change Stream, and durable-collection replay for a connection that opens
 * *after* the write already happened (proving replay doesn't depend on the change stream having
 * been open at write time — the whole reason this is built on `sync_actions`, not memory).
 *
 * Needs a real listening server (not just supertest's ad-hoc request) because the assertion is
 * about an open, live-streaming connection receiving a *second*, independent request's effects.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";
const TEAM_ID = "t-trendzo";
const BACKLOG_STATE_ID = "state-trendzo-backlog";

interface SseFrame {
  event: string;
  data: unknown;
}

function openSseStream(port: number, cookie: string, since: number) {
  const frames: SseFrame[] = [];
  let buffer = "";

  const req = http.request({
    host: "127.0.0.1",
    port,
    path: `/api/sync/events?since=${since}`,
    headers: { Cookie: cookie, Accept: "text/event-stream" },
  });
  req.end();

  const ready = new Promise<void>((resolve, reject) => {
    req.on("response", (res) => {
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        let boundary = buffer.indexOf("\n\n");
        while (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const eventLine = raw.split("\n").find((l) => l.startsWith("event: "));
          const dataLine = raw.split("\n").find((l) => l.startsWith("data: "));
          if (eventLine && dataLine) {
            frames.push({
              event: eventLine.slice("event: ".length),
              data: JSON.parse(dataLine.slice("data: ".length)),
            });
          }
          boundary = buffer.indexOf("\n\n");
        }
      });
      resolve();
    });
    req.on("error", reject);
  });

  return {
    frames,
    ready,
    close: () => req.destroy(),
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe("sync engine: GET /api/sync/events (Change Streams)", () => {
  const app = createApp();
  let server: http.Server;
  let port: number;
  let cookie: string;
  const createdIssueIds: string[] = [];

  beforeAll(async () => {
    await connectDb();
    server = app.listen(0);
    port = (server.address() as AddressInfo).port;
    const issued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    cookie = `access_token=${issued.accessToken}`;
  });

  afterAll(async () => {
    await Promise.all([
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      SyncActionModel.deleteMany({ modelId: { $in: createdIssueIds } }),
    ]);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await disconnectDb();
  });

  function issuePayload() {
    const id = randomUUID();
    createdIssueIds.push(id);
    return {
      id,
      identifier: `EVT-${id.slice(0, 6)}`,
      number: 1,
      teamId: TEAM_ID,
      title: "Events test issue",
      stateId: BACKLOG_STATE_ID,
      priority: 0,
      creatorId: ADMIN_USER_ID,
      labelIds: [],
      subscriberIds: [],
      sortOrder: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  function mutate(transactions: unknown[]) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({ clientId: "vitest-events", transactions });
  }

  it("sends a handshake immediately, then delivers a live mutation via the change stream", async () => {
    const stream = openSseStream(port, cookie, 0);
    await stream.ready;
    await waitFor(() => stream.frames.some((f) => f.event === "handshake"));
    expect(stream.frames[0]?.event).toBe("handshake");

    const payload = issuePayload();
    const before = stream.frames.length;
    const mutRes = await mutate([
      {
        id: randomUUID(),
        kind: "create",
        modelName: "Issue",
        modelId: payload.id,
        payload,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(mutRes.body.ok).toBe(true);

    await waitFor(() =>
      stream.frames
        .slice(before)
        .some((f) => f.event === "action" && (f.data as any).modelId === payload.id),
    );
    const action = stream.frames.find((f) => f.event === "action" && (f.data as any).modelId === payload.id);
    expect(action?.data).toMatchObject({ modelName: "Issue", action: "I" });

    stream.close();
  });

  it("replays from the durable collection for a connection opened AFTER the write", async () => {
    // Get the current high-water mark, then write while nothing is subscribed.
    const before = await request(app).get("/api/sync/bootstrap").set("Cookie", cookie);
    const sinceBaseline = JSON.parse(before.text.trim().split("\n").pop()!).lastSyncId;

    const payload = issuePayload();
    const mutRes = await mutate([
      {
        id: randomUUID(),
        kind: "create",
        modelName: "Issue",
        modelId: payload.id,
        payload,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(mutRes.body.ok).toBe(true);

    // Only NOW open the stream — this connection's change stream was never open at write time;
    // it must find the action via the replay query against `sync_actions`, not live delivery.
    const stream = openSseStream(port, cookie, sinceBaseline);
    await stream.ready;
    await waitFor(() =>
      stream.frames.some((f) => f.event === "action" && (f.data as any).modelId === payload.id),
    );
    const action = stream.frames.find((f) => f.event === "action" && (f.data as any).modelId === payload.id);
    expect(action?.data).toMatchObject({ modelName: "Issue", action: "I" });

    stream.close();
  });

  it("401s an unauthenticated events connection", async () => {
    const res = await request(app).get("/api/sync/events?since=0");
    expect(res.status).toBe(401);
  });
});
