import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { RoleAssignmentModel, assignSystemRole } from "../src/core/authz";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { ActivityModel } from "../src/modules/activities";
import { createSession } from "../src/modules/auth/service";
import { CommentModel } from "../src/modules/comments";
import { IssueModel } from "../src/modules/issues";
import { LabelModel } from "../src/modules/labels";
import { MilestoneModel } from "../src/modules/milestones";
import { ProjectModel } from "../src/modules/projects";
import { TeamModel } from "../src/modules/teams";
import { UserModel } from "../src/modules/users";
import { UserSettingsModel } from "../src/modules/view-preferences";
import { WorkflowStateModel } from "../src/modules/workflow-states";

/**
 * Phase 10 acceptance tests (docs/IMPLEMENTATION_PLAN.md): server-generated Activity rows for
 * Issue changes and Comment creation, the milestone-completion recompute, and UserSettings'
 * complete-row-only update rule. Disposable team/states/user per the Phase 8 lesson — never
 * touch the shared seeded team/admin's own data destructively.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";
const TEAM_ID = `test-team-${randomUUID()}`;
const TEAM_KEY = `TCX${randomUUID().slice(0, 6).toUpperCase()}`;
const STATE_BACKLOG = `${TEAM_ID}-backlog`;
const STATE_STARTED = `${TEAM_ID}-started`;
const STATE_COMPLETED = `${TEAM_ID}-completed`;

describe("collaboration & user surfaces (Phase 10)", () => {
  const app = createApp();
  let adminCookie: string;
  let memberCookie: string;
  let memberUserId: string;
  const createdIssueIds: string[] = [];
  const createdProjectIds: string[] = [];
  const createdMilestoneIds: string[] = [];
  const createdLabelIds: string[] = [];
  const createdCommentIds: string[] = [];

  beforeAll(async () => {
    await connectDb();

    await TeamModel.create({
      id: TEAM_ID,
      workspaceId: WORKSPACE_ID,
      key: TEAM_KEY,
      name: "Collaboration Test Team",
      icon: "Team",
      color: "#000000",
      sortOrder: 999,
      cyclesEnabled: false,
      triageEnabled: false,
      issueCounter: 1,
    });
    await WorkflowStateModel.insertMany([
      { id: STATE_BACKLOG, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Backlog", color: "#888", category: "backlog", position: 0 },
      { id: STATE_STARTED, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Started", color: "#888", category: "started", position: 1 },
      { id: STATE_COMPLETED, workspaceId: WORKSPACE_ID, teamId: TEAM_ID, name: "Completed", color: "#888", category: "completed", position: 2 },
    ]);

    const adminIssued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    adminCookie = `access_token=${adminIssued.accessToken}`;

    memberUserId = randomUUID();
    await UserModel.create({
      id: memberUserId,
      workspaceId: WORKSPACE_ID,
      email: `${memberUserId}@example.test`,
      name: "Collab Test Member",
      displayName: "Collab Test Member",
      initials: "CM",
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
      IssueModel.deleteMany({ id: { $in: createdIssueIds } }),
      ActivityModel.deleteMany({ issueId: { $in: createdIssueIds } }),
      ActivityModel.deleteMany({ projectId: { $in: createdProjectIds } }),
      CommentModel.deleteMany({ id: { $in: createdCommentIds } }),
      ProjectModel.deleteMany({ id: { $in: createdProjectIds } }),
      MilestoneModel.deleteMany({ id: { $in: createdMilestoneIds } }),
      LabelModel.deleteMany({ id: { $in: createdLabelIds } }),
      UserSettingsModel.deleteMany({ id: memberUserId }),
      SyncActionModel.deleteMany({
        modelId: {
          $in: [...createdIssueIds, ...createdProjectIds, ...createdMilestoneIds, ...createdLabelIds, ...createdCommentIds],
        },
      }),
      UserModel.deleteOne({ id: memberUserId }),
      RoleAssignmentModel.deleteMany({ userId: memberUserId }),
    ]);
    await disconnectDb();
  });

  function mutate(cookie: string, transactions: unknown[]) {
    return request(app)
      .post("/api/sync/mutation")
      .set("Cookie", cookie)
      .send({ clientId: "vitest-collab", transactions });
  }

  function tx(kind: string, modelName: string, modelId: string, payload?: Record<string, unknown>) {
    return {
      id: randomUUID(),
      kind,
      modelName,
      modelId,
      ...(payload ? { payload } : {}),
      batchIndex: 0,
      createdAt: new Date().toISOString(),
      status: "executing",
    };
  }

  async function createTestIssue(extra: Record<string, unknown> = {}) {
    const id = randomUUID();
    createdIssueIds.push(id);
    const payload = {
      id,
      identifier: "X-1",
      number: 1,
      teamId: TEAM_ID,
      title: "Collab test issue",
      stateId: STATE_BACKLOG,
      priority: 0,
      creatorId: ADMIN_USER_ID,
      labelIds: [],
      subscriberIds: [],
      sortOrder: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...extra,
    };
    const res = await mutate(adminCookie, [tx("create", "Issue", id, payload)]);
    expect(res.body.ok).toBe(true);
    return id;
  }

  async function createTestProject(extra: Record<string, unknown> = {}) {
    const id = randomUUID();
    createdProjectIds.push(id);
    const res = await mutate(adminCookie, [
      tx("create", "Project", id, {
        id,
        name: "Collab Test Project",
        color: "#123456",
        statusCategory: "started",
        health: "noUpdate",
        priority: 0,
        memberIds: [],
        teamIds: [TEAM_ID],
        sortOrder: 5000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...extra,
      }),
    ]);
    expect(res.body.ok).toBe(true);
    return id;
  }

  it("stateChanged: human-readable names, exactly one Activity row per transition", async () => {
    const issueId = await createTestIssue();

    const res = await mutate(adminCookie, [tx("update", "Issue", issueId, { stateId: STATE_STARTED })]);
    expect(res.body.ok).toBe(true);

    const activities = await ActivityModel.find({ workspaceId: WORKSPACE_ID, issueId }).lean();
    expect(activities).toHaveLength(1);
    expect(activities[0]).toMatchObject({ type: "stateChanged", from: "Backlog", to: "Started" });
  });

  it("priorityChanged: human-readable priority words", async () => {
    const issueId = await createTestIssue({ priority: 0 });

    const res = await mutate(adminCookie, [tx("update", "Issue", issueId, { priority: 2 })]);
    expect(res.body.ok).toBe(true);

    const activity = await ActivityModel.findOne({ workspaceId: WORKSPACE_ID, issueId, type: "priorityChanged" }).lean();
    expect(activity).toMatchObject({ from: "No priority", to: "High" });
  });

  it("assigneeChanged: assign then unassign", async () => {
    const issueId = await createTestIssue();

    const assign = await mutate(adminCookie, [tx("update", "Issue", issueId, { assigneeId: memberUserId })]);
    expect(assign.body.ok).toBe(true);
    const unassign = await mutate(adminCookie, [tx("update", "Issue", issueId, { assigneeId: null })]);
    expect(unassign.body.ok).toBe(true);

    const activities = await ActivityModel.find({ workspaceId: WORKSPACE_ID, issueId, type: "assigneeChanged" })
      .sort({ createdAt: 1 })
      .lean();
    expect(activities).toHaveLength(2);
    expect(activities[0]).toMatchObject({ to: "Collab Test Member" });
    expect(activities[0]!.from).toBeUndefined();
    expect(activities[1]).toMatchObject({ from: "Collab Test Member" });
    expect(activities[1]!.to).toBeUndefined();
  });

  it("labelAdded/labelRemoved: diffs the labelIds array", async () => {
    const labelAId = randomUUID();
    const labelBId = randomUUID();
    createdLabelIds.push(labelAId, labelBId);
    await LabelModel.insertMany([
      { id: labelAId, workspaceId: WORKSPACE_ID, name: "Label A", color: "#111", isGroup: false },
      { id: labelBId, workspaceId: WORKSPACE_ID, name: "Label B", color: "#222", isGroup: false },
    ]);
    const issueId = await createTestIssue({ labelIds: [labelAId] });

    const res = await mutate(adminCookie, [tx("update", "Issue", issueId, { labelIds: [labelBId] })]);
    expect(res.body.ok).toBe(true);

    const added = await ActivityModel.findOne({ workspaceId: WORKSPACE_ID, issueId, type: "labelAdded" }).lean();
    const removed = await ActivityModel.findOne({ workspaceId: WORKSPACE_ID, issueId, type: "labelRemoved" }).lean();
    expect(added).toMatchObject({ to: "Label B" });
    expect(removed).toMatchObject({ from: "Label A" });
  });

  it("projectChanged: attach then detach", async () => {
    const projectId = await createTestProject({ name: "Assignment Target Project" });
    const issueId = await createTestIssue();

    const attach = await mutate(adminCookie, [tx("update", "Issue", issueId, { projectId })]);
    expect(attach.body.ok).toBe(true);
    const detach = await mutate(adminCookie, [tx("update", "Issue", issueId, { projectId: null })]);
    expect(detach.body.ok).toBe(true);

    const activities = await ActivityModel.find({ workspaceId: WORKSPACE_ID, issueId, type: "projectChanged" })
      .sort({ createdAt: 1 })
      .lean();
    expect(activities).toHaveLength(2);
    expect(activities[0]).toMatchObject({ to: "Assignment Target Project" });
    expect(activities[1]).toMatchObject({ from: "Assignment Target Project" });
  });

  it("milestoneCompleted: fires only once all sibling issues reach the completed category", async () => {
    const projectId = await createTestProject({ name: "Milestone Parent Project" });
    const milestoneId = randomUUID();
    createdMilestoneIds.push(milestoneId);
    await MilestoneModel.create({
      id: milestoneId,
      workspaceId: WORKSPACE_ID,
      projectId,
      name: "Launch milestone",
      sortOrder: 100,
    });

    const issue1 = await createTestIssue({ milestoneId, stateId: STATE_STARTED });
    const issue2 = await createTestIssue({ milestoneId, stateId: STATE_STARTED });

    const first = await mutate(adminCookie, [tx("update", "Issue", issue1, { stateId: STATE_COMPLETED })]);
    expect(first.body.ok).toBe(true);
    expect(
      await ActivityModel.findOne({ workspaceId: WORKSPACE_ID, projectId, type: "milestoneCompleted" }).lean(),
    ).toBeNull();

    const second = await mutate(adminCookie, [tx("update", "Issue", issue2, { stateId: STATE_COMPLETED })]);
    expect(second.body.ok).toBe(true);
    const completedActivity = await ActivityModel.findOne({
      workspaceId: WORKSPACE_ID,
      projectId,
      type: "milestoneCompleted",
    }).lean();
    expect(completedActivity).toMatchObject({ to: "Launch milestone" });
  });

  it("commented: creating a Comment generates a commented Activity", async () => {
    const issueId = await createTestIssue();
    const commentId = randomUUID();
    createdCommentIds.push(commentId);
    const now = new Date().toISOString();

    const res = await mutate(adminCookie, [
      tx("create", "Comment", commentId, {
        id: commentId,
        issueId,
        authorId: "someone-the-client-guessed",
        body: "Nice work.",
        createdAt: now,
        updatedAt: now,
      }),
    ]);
    expect(res.body.ok).toBe(true);

    const activity = await ActivityModel.findOne({ workspaceId: WORKSPACE_ID, issueId, type: "commented" }).lean();
    expect(activity).toMatchObject({ actorId: ADMIN_USER_ID });
  });

  it("UserSettings: rejects a partial update, accepts a complete row", async () => {
    const fullRow = {
      id: memberUserId,
      homeView: "myIssues",
      theme: "system",
      firstDayOfWeek: "Monday",
      displayFullNames: false,
      convertEmoticons: true,
      commentSubmitKey: "Enter",
      fontSize: "default",
      pointerCursor: false,
      underlineLinks: false,
      disableAnimations: false,
      openInDesktop: false,
      autoAssignSelf: false,
      assignOnStart: false,
    };

    const created = await mutate(memberCookie, [tx("create", "UserSettings", memberUserId, fullRow)]);
    expect(created.body.ok).toBe(true);

    const partial = await mutate(memberCookie, [tx("update", "UserSettings", memberUserId, { theme: "dark" })]);
    expect(partial.status).toBe(200); // never a bare 4xx/5xx
    expect(partial.body.ok).toBe(false);

    const complete = await mutate(memberCookie, [
      tx("update", "UserSettings", memberUserId, { ...fullRow, theme: "dark" }),
    ]);
    expect(complete.body.ok).toBe(true);
    const stored = await UserSettingsModel.findOne({ workspaceId: WORKSPACE_ID, id: memberUserId }).lean();
    expect((stored as any).theme).toBe("dark");
  });
});
