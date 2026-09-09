import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { connectDb, disconnectDb } from "../src/config/db";
import { SyncActionModel } from "../src/core/sync-engine/models";
import { createSession } from "../src/modules/auth/service";
import { InitiativeModel } from "../src/modules/initiatives";
import { MilestoneModel } from "../src/modules/milestones";
import { ProjectModel, ProjectUpdateModel } from "../src/modules/projects";

/**
 * Phase 9 acceptance test (docs/IMPLEMENTATION_PLAN.md): full CRUD for Project/Milestone/Initiative
 * via the generic mutation contract, plus the new slug-generation behavior (task 2) — server mints
 * a `name-slug-<12hex>` slug when the client omits one, and respects an explicit one otherwise.
 */

const WORKSPACE_ID = "ws-synquic";
const ADMIN_USER_ID = "u-yk";
const TEAM_ID = "t-trendzo";

describe("projects/milestones/initiatives: full CRUD (Phase 9)", () => {
  const app = createApp();
  let cookie: string;
  const createdIds = { projects: [] as string[], milestones: [] as string[], initiatives: [] as string[], updates: [] as string[] };

  beforeAll(async () => {
    await connectDb();
    const issued = await createSession(ADMIN_USER_ID, WORKSPACE_ID, { userAgent: "vitest" });
    cookie = `access_token=${issued.accessToken}`;
  });

  afterAll(async () => {
    await Promise.all([
      ProjectModel.deleteMany({ id: { $in: createdIds.projects } }),
      MilestoneModel.deleteMany({ id: { $in: createdIds.milestones } }),
      InitiativeModel.deleteMany({ id: { $in: createdIds.initiatives } }),
      ProjectUpdateModel.deleteMany({ id: { $in: createdIds.updates } }),
      SyncActionModel.deleteMany({
        modelId: {
          $in: [...createdIds.projects, ...createdIds.milestones, ...createdIds.initiatives, ...createdIds.updates],
        },
      }),
    ]);
    await disconnectDb();
  });

  function mutate(transactions: unknown[]) {
    return request(app).post("/api/sync/mutation").set("Cookie", cookie).send({ clientId: "vitest-phase9", transactions });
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

  it("creates a Project without a slug -> server generates name-slug-<12hex>; full CRUD round trip", async () => {
    const id = randomUUID();
    createdIds.projects.push(id);

    const createRes = await mutate([
      tx("create", "Project", id, {
        id,
        name: "Phase 9 Test Project",
        color: "#123456",
        statusCategory: "backlog",
        health: "noUpdate",
        priority: 0,
        memberIds: [ADMIN_USER_ID],
        teamIds: [TEAM_ID],
        sortOrder: 5000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        // slug deliberately omitted
      }),
    ]);
    expect(createRes.body.ok).toBe(true);

    const created = await ProjectModel.findOne({ workspaceId: WORKSPACE_ID, id }).lean();
    expect((created as any).slug).toMatch(/^phase-9-test-project-[0-9a-f]{12}$/);

    const updateRes = await mutate([tx("update", "Project", id, { name: "Renamed Project", priority: 2 })]);
    expect(updateRes.body.ok).toBe(true);
    const updated = await ProjectModel.findOne({ workspaceId: WORKSPACE_ID, id }).lean();
    expect(updated).toMatchObject({ name: "Renamed Project", priority: 2 });
    expect((updated as any).slug).toBe((created as any).slug); // update never touches an existing slug

    const deleteRes = await mutate([tx("delete", "Project", id)]);
    expect(deleteRes.body.ok).toBe(true);
    expect(await ProjectModel.findOne({ workspaceId: WORKSPACE_ID, id }).lean()).toBeNull();
  });

  it("respects an explicit slug supplied by the client", async () => {
    const id = randomUUID();
    createdIds.projects.push(id);
    const explicitSlug = `explicit-slug-${randomUUID().slice(0, 8)}`;

    const res = await mutate([
      tx("create", "Project", id, {
        id,
        slug: explicitSlug,
        name: "Explicit Slug Project",
        color: "#654321",
        statusCategory: "planned",
        health: "noUpdate",
        priority: 0,
        memberIds: [],
        teamIds: [TEAM_ID],
        sortOrder: 5100,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ]);
    expect(res.body.ok).toBe(true);
    const stored = await ProjectModel.findOne({ workspaceId: WORKSPACE_ID, id }).lean();
    expect((stored as any).slug).toBe(explicitSlug);
  });

  it("full CRUD for Milestone, linked to a real project", async () => {
    const projectId = randomUUID();
    createdIds.projects.push(projectId);
    await mutate([
      tx("create", "Project", projectId, {
        id: projectId,
        name: "Milestone Parent Project",
        color: "#111111",
        statusCategory: "started",
        health: "noUpdate",
        priority: 0,
        memberIds: [],
        teamIds: [TEAM_ID],
        sortOrder: 5200,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ]);

    const milestoneId = randomUUID();
    createdIds.milestones.push(milestoneId);
    const createRes = await mutate([
      tx("create", "Milestone", milestoneId, {
        id: milestoneId,
        projectId,
        name: "M1 · First milestone",
        sortOrder: 100,
      }),
    ]);
    expect(createRes.body.ok).toBe(true);

    const updateRes = await mutate([
      tx("update", "Milestone", milestoneId, { targetDate: "2026-12-31" }),
    ]);
    expect(updateRes.body.ok).toBe(true);
    const updated = await MilestoneModel.findOne({ workspaceId: WORKSPACE_ID, id: milestoneId }).lean();
    expect((updated as any).targetDate).toBe("2026-12-31");

    const clearRes = await mutate([tx("update", "Milestone", milestoneId, { targetDate: null })]);
    expect(clearRes.body.ok).toBe(true);
    const cleared = await MilestoneModel.findOne({ workspaceId: WORKSPACE_ID, id: milestoneId }).lean();
    expect(Object.prototype.hasOwnProperty.call(cleared, "targetDate")).toBe(false);

    const deleteRes = await mutate([tx("delete", "Milestone", milestoneId)]);
    expect(deleteRes.body.ok).toBe(true);
    expect(await MilestoneModel.findOne({ workspaceId: WORKSPACE_ID, id: milestoneId }).lean()).toBeNull();
  });

  it("creates an Initiative without a slug -> generated; full CRUD round trip", async () => {
    const id = randomUUID();
    createdIds.initiatives.push(id);

    const createRes = await mutate([
      tx("create", "Initiative", id, {
        id,
        name: "Q4 Platform Push",
        status: "planned",
        projectIds: [],
        sortOrder: 100,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ]);
    expect(createRes.body.ok).toBe(true);
    const created = await InitiativeModel.findOne({ workspaceId: WORKSPACE_ID, id }).lean();
    expect((created as any).slug).toMatch(/^q4-platform-push-[0-9a-f]{12}$/);

    const updateRes = await mutate([tx("update", "Initiative", id, { status: "active" })]);
    expect(updateRes.body.ok).toBe(true);

    const deleteRes = await mutate([tx("delete", "Initiative", id)]);
    expect(deleteRes.body.ok).toBe(true);
    expect(await InitiativeModel.findOne({ workspaceId: WORKSPACE_ID, id }).lean()).toBeNull();
  });

  it("creates a ProjectUpdate (posted health update) linked to a real project", async () => {
    const projectId = randomUUID();
    createdIds.projects.push(projectId);
    await mutate([
      tx("create", "Project", projectId, {
        id: projectId,
        name: "Update Parent Project",
        color: "#222222",
        statusCategory: "started",
        health: "noUpdate",
        priority: 0,
        memberIds: [],
        teamIds: [TEAM_ID],
        sortOrder: 5300,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ]);

    const updateId = randomUUID();
    createdIds.updates.push(updateId);
    const res = await mutate([
      tx("create", "ProjectUpdate", updateId, {
        id: updateId,
        projectId,
        authorId: "someone-the-client-guessed", // overwritten to the real actor
        health: "atRisk",
        body: "Slipping on the delivery flow milestone.",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    ]);
    expect(res.body.ok).toBe(true);
    const stored = await ProjectUpdateModel.findOne({ workspaceId: WORKSPACE_ID, id: updateId }).lean();
    expect(stored).toMatchObject({ health: "atRisk", authorId: ADMIN_USER_ID });
  });
});
