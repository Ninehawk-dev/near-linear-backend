import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import { IssueModel } from "../src/modules/issues";

/**
 * Phase 8 acceptance tests (docs/IMPLEMENTATION_PLAN.md): server-owned issue numbering, including
 * the explicit load-test acceptance criterion — concurrent creates in the same team never produce
 * a duplicate number, because allocation goes through `nextIssueNumber`'s atomic `$inc`
 * (core/sync-engine/counters.ts), not a read-then-write.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";
const TEAM_ID = "t-trendzo";
const TEAM_KEY = "TRENDZO";
const BACKLOG_STATE_ID = "state-trendzo-backlog";

describe("issues: server-owned numbering (Phase 8)", () => {
  const app = createApp();
  let cookie: string;
  const createdIssueIds: string[] = [];

  beforeAll(async () => {
    await connectDb();
    const issued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    cookie = `access_token=${issued.accessToken}`;
  });

  afterAll(async () => {
    await Promise.all([
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      SyncActionModel.deleteMany({ modelId: { $in: createdIssueIds } }),
    ]);
    await disconnectDb();
  });

  function issuePayload(overrides: Record<string, unknown> = {}) {
    const id = randomUUID();
    createdIssueIds.push(id);
    return {
      id,
      identifier: "GUESSED-1", // deliberately wrong — must be overwritten
      number: 999999, // deliberately wrong — must be overwritten
      teamId: TEAM_ID,
      title: "Numbering test issue",
      stateId: BACKLOG_STATE_ID,
      priority: 0,
      creatorId: ADMIN_USER_ID,
      labelIds: [],
      subscriberIds: [],
      sortOrder: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  function createIssue(payload: Record<string, unknown>) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({
        clientId: "vitest-numbering",
        transactions: [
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
        ],
      });
  }

  it("ignores the client's guessed number/identifier and allocates a real, sequential one", async () => {
    const a = issuePayload();
    const resA = await createIssue(a);
    expect(resA.body.ok).toBe(true);

    const b = issuePayload();
    const resB = await createIssue(b);
    expect(resB.body.ok).toBe(true);

    const [storedA, storedB] = await Promise.all([
      IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: a.id }).lean(),
      IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: b.id }).lean(),
    ]);

    expect((storedA as any).number).not.toBe(999999);
    expect((storedA as any).identifier).not.toBe("GUESSED-1");
    expect((storedA as any).identifier).toBe(`${TEAM_KEY}-${(storedA as any).number}`);
    expect((storedB as any).identifier).toBe(`${TEAM_KEY}-${(storedB as any).number}`);
    expect((storedB as any).number).not.toBe((storedA as any).number);
  });

  it("never allocates a duplicate number under real concurrency (load-test)", async () => {
    const CONCURRENCY = 15;
    const payloads = Array.from({ length: CONCURRENCY }, () => issuePayload());

    const responses = await Promise.all(payloads.map((p) => createIssue(p)));
    for (const res of responses) {
      expect(res.body.ok).toBe(true);
    }

    const stored = await IssueModel.find({
      workspaceId: WORKSPACE_ID,
      id: { $in: payloads.map((p) => p.id) },
    }).lean();
    expect(stored).toHaveLength(CONCURRENCY);

    const numbers = stored.map((s: any) => s.number);
    const uniqueNumbers = new Set(numbers);
    expect(uniqueNumbers.size).toBe(CONCURRENCY); // no duplicates, no collisions

    const identifiers = new Set(stored.map((s: any) => s.identifier));
    expect(identifiers.size).toBe(CONCURRENCY); // identifiers derived from numbers are unique too
  });
});
