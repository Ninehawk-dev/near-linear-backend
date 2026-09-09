import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { RoleAssignmentModel, assignSystemRole } from "../src/core/authz";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import { IssueModel } from "../src/modules/issues";
import { TeamModel } from "../src/modules/teams";
import { UserModel } from "../src/modules/users";
import { WorkflowStateModel, WorkflowTransitionRuleModel } from "../src/modules/workflow-states";

/**
 * Phase 8 acceptance tests for the opt-in workflow transition engine (docs/IMPLEMENTATION_PLAN.md
 * task 4) — a capability beyond the contract. Uses a fully disposable team/states/user (not the
 * shared seeded demo team) specifically so installing transition rules here can never affect any
 * other concurrently-running test's issue-state updates.
 */

const WORKSPACE_ID = "ws-synquic";
const TEAM_ID = `test-team-${randomUUID()}`;
const TEAM_KEY = "TTX";
const STATE_BACKLOG = `${TEAM_ID}-backlog`;
const STATE_STARTED = `${TEAM_ID}-started`;
const STATE_COMPLETED = `${TEAM_ID}-completed`;

describe("issues: opt-in workflow transition engine (Phase 8)", () => {
  const app = createApp();
  let adminCookie: string;
  let memberCookie: string;
  let memberUserId: string;
  const createdIssueIds: string[] = [];

  beforeAll(async () => {
    await connectDb();

    await TeamModel.create({
      id: TEAM_ID,
      workspaceId: WORKSPACE_ID,
      key: TEAM_KEY,
      name: "Transition Test Team",
      icon: "Team",
      color: "#000000",
      sortOrder: 999,
      cyclesEnabled: false,
      triageEnabled: false,
      issueCounter: 1,
    });
    await WorkflowStateModel.insertMany([
      { id: STATE_BACKLOG, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Backlog", color: "#888", category: "backlog", position: 0 },
      { id: STATE_STARTED, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Started", color: "#888", category: "started", position: 0 },
      { id: STATE_COMPLETED, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Completed", color: "#888", category: "completed", position: 0 },
    ]);

    const adminIssued = await createSession("u-yk", WORKSPACE_ID, { userAgent: "vitest" });
    adminCookie = `access_token=${adminIssued.accessToken}`;

    memberUserId = randomUUID();
    await UserModel.create({
      id: memberUserId,
      workspaceId: WORKSPACE_ID,
      email: `${memberUserId}@example.test`,
      name: "Transition Test Member",
      displayName: "Transition Test Member",
      initials: "TM",
      avatarColor: "#000000",
      role: "member",
    });
    await assignSystemRole(memberUserId, WORKSPACE_ID, "member");
    const memberIssued = await createSession(memberUserId, WORKSPACE_ID, { userAgent: "vitest" });
    memberCookie = `access_token=${memberIssued.accessToken}`;
  });

  afterAll(async () => {
    await Promise.all([
      TeamModel.deleteOne({ id: TEAM_ID, workspaceId: WORKSPACE_ID }),
      WorkflowStateModel.deleteMany({ teamId: TEAM_ID, workspaceId: WORKSPACE_ID }),
      WorkflowTransitionRuleModel.deleteMany({ teamId: TEAM_ID, workspaceId: WORKSPACE_ID }),
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      SyncActionModel.deleteMany({ modelId: { $in: createdIssueIds } }),
      UserModel.deleteOne({ id: memberUserId }),
      RoleAssignmentModel.deleteMany({ userId: memberUserId }),
    ]);
    await disconnectDb();
  });

  function mutate(cookie: string, transactions: unknown[]) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({ clientId: "vitest-transitions", transactions });
  }

  async function createTestIssue(stateId: string, extra: Record<string, unknown> = {}) {
    const id = randomUUID();
    createdIssueIds.push(id);
    const payload = {
      id,
      identifier: "X-1",
      number: 1,
      teamId: TEAM_ID,
      title: "Transition test issue",
      stateId,
      priority: 0,
      creatorId: "u-yk",
      labelIds: [],
      subscriberIds: [],
      sortOrder: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...extra,
    };
    const res = await mutate(adminCookie, [
      {
        id: randomUUID(),
        kind: "create",
        modelName: "Issue",
        modelId: id,
        payload,
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
    expect(res.body.ok).toBe(true);
    return id;
  }

  function updateState(cookie: string, issueId: string, stateId: string, extra: Record<string, unknown> = {}) {
    return mutate(cookie, [
      {
        id: randomUUID(),
        kind: "update",
        modelName: "Issue",
        modelId: issueId,
        payload: { stateId, ...extra },
        batchIndex: 0,
        createdAt: new Date().toISOString(),
        status: "executing",
      },
    ]);
  }

  it("with no rules configured, any category to any category is allowed (today's behavior)", async () => {
    const issueId = await createTestIssue(STATE_BACKLOG);
    const res = await updateState(adminCookie, issueId, STATE_COMPLETED);
    expect(res.body.ok).toBe(true);
    const stored = await IssueModel.findOne({ workspaceId: WORKSPACE_ID, id: issueId }).lean();
    expect((stored as any).stateId).toBe(STATE_COMPLETED);
  });

  it("once a rule exists for the team, an uncovered transition is rejected as a 200", async () => {
    await WorkflowTransitionRuleModel.create({
      workspaceId: WORKSPACE_ID,
      teamId: TEAM_ID,
      fromCategory: "backlog",
      toCategory: "started",
    });

    const issueId = await createTestIssue(STATE_BACKLOG);

    // Allowed by the rule.
    const allowed = await updateState(adminCookie, issueId, STATE_STARTED);
    expect(allowed.body.ok).toBe(true);

    // NOT covered by any rule (started -> completed has no rule).
    const denied = await updateState(adminCookie, issueId, STATE_COMPLETED);
    expect(denied.status).toBe(200); // never a 403/500
    expect(denied.body.ok).toBe(false);
    const [message] = Object.values(denied.body.rejected) as string[];
    expect(message).toContain("no transition rule allows it");
  });

  it("enforces requiredFields on the resulting row", async () => {
    await WorkflowTransitionRuleModel.create({
      workspaceId: WORKSPACE_ID,
      teamId: TEAM_ID,
      fromCategory: "started",
      toCategory: "completed",
      requiredFields: ["estimate"],
    });

    const issueId = await createTestIssue(STATE_STARTED);

    const withoutEstimate = await updateState(adminCookie, issueId, STATE_COMPLETED);
    expect(withoutEstimate.body.ok).toBe(false);
    const [message] = Object.values(withoutEstimate.body.rejected) as string[];
    expect(message).toContain("estimate");

    const withEstimate = await updateState(adminCookie, issueId, STATE_COMPLETED, { estimate: 3 });
    expect(withEstimate.body.ok).toBe(true);
  });

  it("enforces requiredAttribute on top of the base issue:update grant", async () => {
    await WorkflowTransitionRuleModel.create({
      workspaceId: WORKSPACE_ID,
      teamId: TEAM_ID,
      fromCategory: "backlog",
      toCategory: "completed",
      requiredAttribute: "team:manage", // member has issue:update but not team:manage
    });

    // Ownership doesn't matter here — issue:update (which the member has) doesn't care who
    // created the issue; only the transition rule's requiredAttribute is what's under test.
    const memberIssue = await createTestIssue(STATE_BACKLOG);
    const deniedForMember = await updateState(memberCookie, memberIssue, STATE_COMPLETED);
    expect(deniedForMember.body.ok).toBe(false);
    const [message] = Object.values(deniedForMember.body.rejected) as string[];
    expect(message).toContain("team:manage");

    const adminIssue = await createTestIssue(STATE_BACKLOG);
    const allowedForAdmin = await updateState(adminCookie, adminIssue, STATE_COMPLETED);
    expect(allowedForAdmin.body.ok).toBe(true);
  });
});
