import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { env } from "../src/config/env";
import { AttributeModel, RoleAssignmentModel, RoleModel, assignSystemRole } from "../src/core/authz";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import {
  IntegrationConnectionModel,
  IntegrationMessageModel,
  IntegrationRuleModel,
} from "../src/modules/integrations";
import { IssueModel } from "../src/modules/issues";
import { TeamModel } from "../src/modules/teams";
import { UserModel } from "../src/modules/users";
import { WorkflowStateModel } from "../src/modules/workflow-states";

/**
 * Phase 12 acceptance tests (docs/IMPLEMENTATION_PLAN.md): the inbound webhook pipeline against a
 * disposable connection/rule/team (so this never touches the shared seeded team's issueCounter or
 * issue list), plus one test of the zero-config fallback against the real sole workspace (the
 * acceptance criterion's own curl-example scenario), signature verification, and idempotency.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";
const TEAM_ID = `test-team-${randomUUID()}`;
const TEAM_KEY = `TIX${randomUUID().slice(0, 6).toUpperCase()}`;
const STATE_BACKLOG = `${TEAM_ID}-backlog`;
const WORKSPACE_NAME = `verify-tenant-${randomUUID()}`;

describe("integrations webhook (Phase 12)", () => {
  const app = createApp();
  let adminCookie: string;
  let botUserId: string;
  let connectionId: string;
  const createdIssueIds: string[] = [];
  const createdMessageProviders: string[] = [];

  beforeAll(async () => {
    await connectDb();

    await TeamModel.create({
      id: TEAM_ID,
      workspaceId: WORKSPACE_ID,
      key: TEAM_KEY,
      name: "Integrations Test Team",
      icon: "Team",
      color: "#000000",
      sortOrder: 999,
      cyclesEnabled: false,
      triageEnabled: false,
      issueCounter: 1,
    });
    await WorkflowStateModel.insertMany([
      { id: STATE_BACKLOG, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Backlog", color: "#888", category: "backlog", position: 0 },
    ]);

    botUserId = randomUUID();
    await UserModel.create({
      id: botUserId,
      workspaceId: WORKSPACE_ID,
      email: `${botUserId}@example.test`,
      name: "Integrations Bot",
      displayName: "Integrations Bot",
      initials: "IB",
      avatarColor: "#000000",
      role: "member",
    });
    await assignSystemRole(botUserId, WORKSPACE_ID, "member");
    env.INTEGRATIONS_ACTOR = botUserId;

    const connection = await IntegrationConnectionModel.create({
      workspaceId: WORKSPACE_ID,
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      status: "connected",
      channels: [{ id: "c-eng", name: "eng" }],
    });
    connectionId = String(connection._id);
    await IntegrationRuleModel.create({
      workspaceId: WORKSPACE_ID,
      connectionId: connection._id,
      channelId: "c-eng",
      teamId: TEAM_ID,
      triggerMode: "command",
    });

    const adminIssued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    adminCookie = `access_token=${adminIssued.accessToken}`;

    // `admin:integrations:manage` is a NEW catalogue attribute (Phase 12) — ensureSystemRolesForWorkspace
    // deliberately never retrofits attributes onto an already-existing system role (an admin's own
    // edits must survive re-seeding; see authz.can.test.ts's "never clobbers a later edit"), so the
    // real seeded "admin" role in this shared dev DB doesn't have it yet. Grant it directly, additive
    // only — exactly what a real deployment migration would do after adding a catalogue attribute.
    const attribute = await AttributeModel.findOne({ key: "admin:integrations:manage" }).lean<{
      _id: unknown;
    } | null>();
    await RoleModel.updateOne(
      { workspaceId: WORKSPACE_ID, name: "admin", isSystem: true },
      { $addToSet: { attributeIds: attribute!._id } },
    );
  });

  afterAll(async () => {
    env.INTEGRATIONS_ACTOR = undefined;
    env.INTEGRATIONS_SIGNING_SECRET = undefined;
    await Promise.all([
      TeamModel.deleteOne({ id: TEAM_ID, workspaceId: WORKSPACE_ID }),
      WorkflowStateModel.deleteMany({ teamId: TEAM_ID, workspaceId: WORKSPACE_ID }),
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      SyncActionModel.deleteMany({ modelId: { $in: createdIssueIds } }),
      UserModel.deleteOne({ id: botUserId }),
      RoleAssignmentModel.deleteMany({ userId: botUserId }),
      IntegrationConnectionModel.deleteMany({ workspaceName: WORKSPACE_NAME }),
      IntegrationRuleModel.deleteMany({ workspaceId: WORKSPACE_ID, teamId: TEAM_ID }),
      IntegrationMessageModel.deleteMany({ provider: { $in: createdMessageProviders } }),
    ]);
    await disconnectDb();
  });

  afterEach(() => {
    env.INTEGRATIONS_SIGNING_SECRET = undefined;
  });

  function post(body: unknown) {
    return request(app)
      .post("/api/integrations/inbound")
      .set("Content-Type", "application/json")
      .send(typeof body === "string" ? body : JSON.stringify(body));
  }

  async function trackIssue(identifier: string): Promise<Record<string, unknown>> {
    const issue = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, identifier }).lean<
      Record<string, unknown>
    >();
    expect(issue).not.toBeNull();
    createdIssueIds.push(issue!.id as string);
    return issue!;
  }

  it("creates a real issue via the connection's rule, with the provenance footer appended", async () => {
    const res = await post({
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      channel: "eng",
      author: "sana",
      text: "/task Fix retailer login",
    });
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(true);
    expect(res.body.identifier).toMatch(new RegExp(`^${TEAM_KEY}-\\d+$`));

    const issue = await trackIssue(res.body.identifier);
    expect(issue.title).toBe("Fix retailer login");
    expect(issue.description).toBe("Created from Slack · #eng · sana");
    expect(issue.priority).toBe(0);
    expect(issue.creatorId).toBe(botUserId);
    expect(issue.stateId).toBe(STATE_BACKLOG);
  });

  it("extracts a priority hint and strips it from the title", async () => {
    const res = await post({
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      channel: "eng",
      author: "raj",
      text: "/task Fix retailer login priority high",
    });
    expect(res.status).toBe(202);
    const issue = await trackIssue(res.body.identifier);
    expect(issue.title).toBe("Fix retailer login");
    expect(issue.priority).toBe(2); // high -> 2
  });

  it("extracts an 'assign me' hint and self-assigns to the bot actor", async () => {
    const res = await post({
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      channel: "eng",
      author: "raj",
      text: "/task Fix retailer login, assign it to me",
    });
    expect(res.status).toBe(202);
    const issue = await trackIssue(res.body.identifier);
    expect(issue.assigneeId).toBe(botUserId);
  });

  it("rejects the trigger mode without creating an issue (command rule, no /task)", async () => {
    const res = await post({
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      channel: "eng",
      author: "raj",
      text: "just chatting, nothing to see here",
    });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      accepted: true,
      ignored: "Not a /task command (rule requires /task)",
    });
    expect(res.body.identifier).toBeUndefined();
  });

  it("ignores an unknown channel on a known connection", async () => {
    const res = await post({
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      channel: "some-other-channel",
      author: "raj",
      text: "/task whatever",
    });
    expect(res.status).toBe(202);
    expect(res.body.ignored).toBe(`Unknown channel for ${WORKSPACE_NAME}`);
  });

  it("ignores messages when the connection is disconnected", async () => {
    await IntegrationConnectionModel.updateOne({ workspaceName: WORKSPACE_NAME }, { $set: { status: "disconnected" } });
    const res = await post({
      provider: "slack",
      workspaceName: WORKSPACE_NAME,
      channel: "eng",
      author: "raj",
      text: "/task whatever",
    });
    expect(res.status).toBe(202);
    expect(res.body.ignored).toBe("Slack workspace is disconnected");
    await IntegrationConnectionModel.updateOne({ workspaceName: WORKSPACE_NAME }, { $set: { status: "connected" } });
  });

  it("falls back to the workspace's sole real workspace and first team when no connection matches", async () => {
    // getSoleWorkspaceOrThrow() (shared with emailPasswordAuth.signup) deterministically resolves
    // to the OLDEST real workspace rather than throwing on ambiguity (Phase 13 note in
    // emailPasswordAuth.ts) — safe even while workspaces.create.test.ts runs concurrently and
    // briefly creates newer real workspaces of its own.
    const unknownTenant = `unmatched-tenant-${randomUUID()}`;
    const res = await post({
      provider: "slack",
      workspaceName: unknownTenant,
      channel: "random",
      author: "raj",
      text: "/task Zero-config fallback works",
    });
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(true);
    expect(typeof res.body.identifier).toBe("string");
    await trackIssue(res.body.identifier);
  });

  describe("idempotency (task 4)", () => {
    it("a repeat messageId returns duplicate:true with the original identifier, durably", async () => {
      createdMessageProviders.push("slack");
      const messageId = `evt-${randomUUID()}`;
      const first = await post({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "/task Idempotency check",
        messageId,
      });
      expect(first.status).toBe(202);
      const identifier = first.body.identifier;
      await trackIssue(identifier);

      const second = await post({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "/task Idempotency check",
        messageId,
      });
      expect(second.status).toBe(202);
      expect(second.body).toMatchObject({ accepted: true, duplicate: true, identifier });

      // Durable — a real DB row, not an in-memory map (the reference's own weak point per §7.5).
      const stored = await IntegrationMessageModel.findOne({ provider: "slack", messageId }).lean();
      expect(stored).toMatchObject({ identifier });

      // Only ONE issue was actually created for this messageId.
      const matches = await IssueModel.find({ workspaceId: WORKSPACE_ID, title: "Idempotency check" }).lean();
      expect(matches).toHaveLength(1);
    });

    it("an ignored message is also remembered, with no identifier", async () => {
      createdMessageProviders.push("slack");
      const messageId = `evt-ignored-${randomUUID()}`;
      const res = await post({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "no trigger here",
        messageId,
      });
      expect(res.body.ignored).toBeDefined();

      const repeat = await post({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "no trigger here",
        messageId,
      });
      expect(repeat.body).toMatchObject({ accepted: true, duplicate: true });
      expect(repeat.body.identifier).toBeUndefined();
    });
  });

  describe("signature verification (task 2)", () => {
    it("requires X-Signature once INTEGRATIONS_SIGNING_SECRET is set", async () => {
      env.INTEGRATIONS_SIGNING_SECRET = "test-signing-secret";
      const res = await post({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "/task should be rejected",
      });
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ accepted: false, error: "Missing X-Signature header" });
    });

    it("rejects a wrong signature", async () => {
      env.INTEGRATIONS_SIGNING_SECRET = "test-signing-secret";
      const body = JSON.stringify({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "/task should be rejected",
      });
      const res = await request(app)
        .post("/api/integrations/inbound")
        .set("Content-Type", "application/json")
        .set("X-Signature", "sha256=" + "0".repeat(64))
        .send(body);
      expect(res.status).toBe(401);
      expect(res.body.error).toBe("Signature verification failed");
    });

    it("accepts a correctly signed request with a fresh timestamp", async () => {
      env.INTEGRATIONS_SIGNING_SECRET = "test-signing-secret";
      const body = JSON.stringify({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "/task Signed request works",
      });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", "test-signing-secret")
        .update(`${timestamp}.${body}`, "utf8")
        .digest("hex");

      const res = await request(app)
        .post("/api/integrations/inbound")
        .set("Content-Type", "application/json")
        .set("X-Timestamp", String(timestamp))
        .set("X-Signature", `sha256=${signature}`)
        .send(body);
      expect(res.status).toBe(202);
      await trackIssue(res.body.identifier);
    });

    it("rejects a stale timestamp outside the 300s replay window", async () => {
      env.INTEGRATIONS_SIGNING_SECRET = "test-signing-secret";
      const body = JSON.stringify({
        provider: "slack",
        workspaceName: WORKSPACE_NAME,
        channel: "eng",
        author: "raj",
        text: "/task should be stale",
      });
      const timestamp = Math.floor(Date.now() / 1000) - 3600;
      const signature = createHmac("sha256", "test-signing-secret")
        .update(`${timestamp}.${body}`, "utf8")
        .digest("hex");

      const res = await request(app)
        .post("/api/integrations/inbound")
        .set("Content-Type", "application/json")
        .set("X-Timestamp", String(timestamp))
        .set("X-Signature", `sha256=${signature}`)
        .send(body);
      expect(res.status).toBe(401);
      expect(res.body.error).toContain("Stale request");
    });
  });

  describe("malformed input", () => {
    it("rejects invalid JSON as a 400 with the contract's exact shape", async () => {
      const res = await request(app)
        .post("/api/integrations/inbound")
        .set("Content-Type", "application/json")
        .send("{not valid json");
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ accepted: false, error: "Invalid JSON body" });
    });

    it("rejects a schema-invalid payload as a 400 with zod issue details", async () => {
      const res = await post({ provider: "carrier-pigeon", workspaceName: "x", channel: "x", author: "x", text: "x" });
      expect(res.status).toBe(400);
      expect(res.body.accepted).toBe(false);
      expect(Array.isArray(res.body.details)).toBe(true);
    });
  });

  describe("admin CRUD for connections/rules", () => {
    it("a non-admin cannot reach the integrations admin API", async () => {
      const res = await request(app).get("/admin/integrations/connections");
      expect(res.status).toBe(401);
    });

    it("lists the connection created in beforeAll and its rule", async () => {
      const res = await request(app).get("/admin/integrations/connections").set("Cookie", adminCookie);
      expect(res.status).toBe(200);
      expect(res.body.data.map((c: { id: string }) => c.id)).toContain(connectionId);

      const rules = await request(app)
        .get(`/admin/integrations/connections/${connectionId}/rules`)
        .set("Cookie", adminCookie);
      expect(rules.status).toBe(200);
      expect(rules.body.data).toHaveLength(1);
      expect(rules.body.data[0]).toMatchObject({ channelId: "c-eng", teamId: TEAM_ID });
    });

    it("creates and deletes a disposable connection via the admin API", async () => {
      const created = await request(app)
        .post("/admin/integrations/connections")
        .set("Cookie", adminCookie)
        .send({ provider: "msteams", workspaceName: `admin-crud-${randomUUID()}`, channels: [] });
      expect(created.status).toBe(201);

      const deleted = await request(app)
        .delete(`/admin/integrations/connections/${created.body.data.id}`)
        .set("Cookie", adminCookie);
      expect(deleted.status).toBe(200);
    });
  });
});
