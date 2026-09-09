import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { assignSystemRole, RoleAssignmentModel } from "../src/core/authz";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import { IssueModel } from "../src/modules/issues";
import { UserModel } from "../src/modules/users";

/**
 * Phase 6 acceptance tests (docs/IMPLEMENTATION_PLAN.md): the generic mutation contract end to
 * end against real Mongo/Atlas — idempotent create, exact rejection strings, the "never a non-2xx
 * for a per-transaction problem" discipline, null-clears-a-field, authorization denial, and
 * batchIndex ordering. Uses the real seeded demo workspace/team/state so Issue creates have a
 * valid `teamId`/`stateId` to reference, plus one disposable low-privilege user for the
 * authorization-denial case.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk"; // seeded admin — has every attribute (Phase 5)
const TEAM_ID = "t-trendzo";
const BACKLOG_STATE_ID = "state-trendzo-backlog";

async function sessionCookie(userId: string): Promise<string> {
  const issued = await createSession(userId, WORKSPACE_ID, { userAgent: "vitest" });
  return `access_token=${issued.accessToken}`;
}

describe("sync engine: POST /api/sync/mutation", () => {
  const app = createApp();
  let adminCookie: string;
  let memberUserId: string;
  let memberCookie: string;
  const createdIssueIds: string[] = [];

  beforeAll(async () => {
    await connectDb();
    adminCookie = await sessionCookie(ADMIN_USER_ID);

    // A disposable, real low-privilege ("member") user for the authorization-denial test.
    memberUserId = randomUUID();
    await UserModel.create({
      id: memberUserId,
      workspaceId: WORKSPACE_ID,
      email: `${memberUserId}@example.test`,
      name: "Test Member",
      displayName: "Test Member",
      initials: "TM",
      avatarColor: "#000000",
      role: "member",
    });
    await assignSystemRole(memberUserId, WORKSPACE_ID, "member");
    memberCookie = await sessionCookie(memberUserId);
  });

  afterAll(async () => {
    await Promise.all([
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      SyncActionModel.deleteMany({ modelId: { $in: createdIssueIds } }),
      UserModel.deleteOne({ id: memberUserId }),
      RoleAssignmentModel.deleteMany({ userId: memberUserId }),
    ]);
    await disconnectDb();
  });

  function issuePayload(overrides: Record<string, unknown> = {}) {
    const id = randomUUID();
    createdIssueIds.push(id);
    return {
      id,
      identifier: `TEST-${id.slice(0, 6)}`,
      number: 999,
      teamId: TEAM_ID,
      title: "A test issue",
      stateId: BACKLOG_STATE_ID,
      priority: 0,
      creatorId: "someone-the-client-guessed-wrong", // must be overwritten by the actor
      labelIds: [],
      subscriberIds: [],
      sortOrder: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  function mutate(cookie: string, transactions: unknown[]) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({ clientId: "vitest-client", transactions });
  }

  it("creates a row, overwrites the client's guessed identity field, and logs a sync_action", async () => {
    const payload = issuePayload();
    const txId = randomUUID();

    const res = await mutate(adminCookie, [
      {
        id: txId,
        kind: "create",
        modelName: "Issue",
        modelId: payload.id,
        payload,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(res.body.rejected).toBeUndefined();

    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(stored).not.toBeNull();
    expect((stored as any).creatorId).toBe(ADMIN_USER_ID); // NOT the client's guess (§8.1 item 4)

    const action = await SyncActionModel.findOne({ workspaceId: WORKSPACE_ID, modelId: payload.id }).lean();
    expect(action).toMatchObject({ modelName: "Issue", action: "I" });
  });

  it("is idempotent: re-sending the same create id replaces, never rejects", async () => {
    const payload = issuePayload({ title: "Original title" });
    const txId = randomUUID();
    const tx = {
      id: txId,
      kind: "create",
      modelName: "Issue",
      modelId: payload.id,
      payload,
      batchIndex: 0,
      createdAt: new Date().toISOString(),
      status: "executing",
    };

    const first = await mutate(adminCookie, [tx]);
    expect(first.body.ok).toBe(true);

    const second = await mutate(adminCookie, [{ ...tx, payload: { ...payload, title: "Replaced title" } }]);
    expect(second.status).toBe(200);
    expect(second.body.ok).toBe(true);
    expect(second.body.rejected).toBeUndefined();

    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect((stored as any).title).toBe("Replaced title");
  });

  it("rejects an unknown model with the contract's exact message, as a 200", async () => {
    const res = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "create",
        modelName: "Spaceship",
        modelId: randomUUID(),
        payload: {},
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);

    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    const [message] = Object.values(res.body.rejected);
    expect(message).toBe('Unknown model "Spaceship"');
  });

  it("rejects an unrecognized transaction kind with the contract's exact message, as a 200", async () => {
    const res = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "teleport",
        modelName: "Issue",
        modelId: randomUUID(),
        payload: {},
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);

    expect(res.status).toBe(200);
    const [message] = Object.values(res.body.rejected);
    expect(message).toBe('Unknown transaction kind "teleport"');
  });

  it("rejects update/delete on a missing row with the contract's exact message, as a 200", async () => {
    const missingId = randomUUID();
    const res = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "update",
        modelName: "Issue",
        modelId: missingId,
        payload: { title: "won't land" },
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);

    expect(res.status).toBe(200);
    const [message] = Object.values(res.body.rejected);
    expect(message).toBe(`Unknown Issue id "${missingId}" for update`);
  });

  it("clears a field with wire null via $unset, not a stored literal null", async () => {
    const payload = issuePayload({ assigneeId: ADMIN_USER_ID });
    await mutate(adminCookie, [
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

    const res = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "update",
        modelName: "Issue",
        modelId: payload.id,
        payload: { assigneeId: null },
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(res.body.ok).toBe(true);

    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(Object.prototype.hasOwnProperty.call(stored, "assigneeId")).toBe(false);
  });

  it("archives and unarchives, toggling archivedAt", async () => {
    const payload = issuePayload();
    await mutate(adminCookie, [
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

    const archiveRes = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "archive",
        modelName: "Issue",
        modelId: payload.id,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(archiveRes.body.ok).toBe(true);
    let stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(typeof (stored as any).archivedAt).toBe("string");

    const unarchiveRes = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "unarchive",
        modelName: "Issue",
        modelId: payload.id,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(unarchiveRes.body.ok).toBe(true);
    stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(Object.prototype.hasOwnProperty.call(stored, "archivedAt")).toBe(false);
  });

  it("denies deleting someone else's issue without issue:delete:any, as a 200 rejection", async () => {
    const payload = issuePayload({ creatorId: ADMIN_USER_ID });
    await mutate(adminCookie, [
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

    // The admin-created issue's real creatorId is ADMIN_USER_ID, not memberUserId — the member
    // has issue:delete:own only, and this isn't their own issue.
    const res = await mutate(memberCookie, [
      {
        id: randomUUID(),
        kind: "delete",
        modelName: "Issue",
        modelId: payload.id,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);

    expect(res.status).toBe(200); // never a 403 (§8.1 item 3)
    expect(res.body.ok).toBe(false);
    const [message] = Object.values(res.body.rejected);
    expect(message).toBe("Not authorized to delete Issue");

    const stillThere = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(stillThere).not.toBeNull();
  });

  it("allows a member to delete their OWN issue via issue:delete:own", async () => {
    const payload = issuePayload({ creatorId: memberUserId });
    await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "create",
        modelName: "Issue",
        modelId: payload.id,
        payload: { ...payload, creatorId: memberUserId },
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    // The create above always forces creatorId to the ACTOR (admin) — so set it directly to
    // simulate "the member created this issue" for this specific ownership test.
    await IssueModel.updateOne(
      { workspaceId: WORKSPACE_ID, id: payload.id },
      { $set: { creatorId: memberUserId } },
    );

    const res = await mutate(memberCookie, [
      {
        id: randomUUID(),
        kind: "delete",
        modelName: "Issue",
        modelId: payload.id,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);

    expect(res.body.ok).toBe(true);
    const gone = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect(gone).toBeNull();
  });

  it("applies batchIndex order, independent of array order", async () => {
    const payload = issuePayload({ title: "start" });
    await mutate(adminCookie, [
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

    // Sent out of order in the array — batchIndex 1 must still land AFTER batchIndex 0's write.
    const res = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "update",
        modelName: "Issue",
        modelId: payload.id,
        payload: { title: "second" },
        batchIndex: 1,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
      {
        id: randomUUID(),
        kind: "update",
        modelName: "Issue",
        modelId: payload.id,
        payload: { title: "first" },
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(res.body.ok).toBe(true);

    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: payload.id }).lean();
    expect((stored as any).title).toBe("second");
  });

  it("400s a malformed envelope (missing `transactions`) rather than accepting it", async () => {
    const res = await request(app)
      .post("/api/sync/mutation")
      .set("Cookie", adminCookie)
      .send({ clientId: "vitest-client" });
    expect(res.status).toBe(400);
  });

  it("400s a genuinely malformed JSON body, not 500", async () => {
    const res = await request(app)
      .post("/api/sync/mutation")
      .set("Cookie", adminCookie)
      .set("Content-Type", "application/json")
      .send("{not valid json");
    expect(res.status).toBe(400);
  });

  it("401s an unauthenticated mutation request", async () => {
    const res = await request(app)
      .post("/api/sync/mutation")
      .send({ clientId: "x", transactions: [] });
    expect(res.status).toBe(401);
  });
});
