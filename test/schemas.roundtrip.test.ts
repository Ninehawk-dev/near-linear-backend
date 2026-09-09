import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectDb, disconnectDb } from "../src/config/db";
import { buildFixtures } from "../src/seed/fixtures";
import { MODEL_MAP, fromDocument, toDocument } from "../src/seed/modelMap";
import type { ModelName } from "../src/seed/fixtures";

/**
 * Phase 1 acceptance test (docs/IMPLEMENTATION_PLAN.md): every one of the 18 sync-wire models can
 * be inserted and read back with the exact shape frontend/BACKEND_API.md §4 documents — minus the
 * `workspaceId` this backend adds server-side. Runs against a real MongoDB (see vitest.config.ts)
 * in a disposable, uniquely-prefixed workspace so it never collides with seeded dev data and
 * cleans up after itself.
 */

const TEST_WORKSPACE_ID = "test-ws-schema-roundtrip";

/**
 * Models frontend/src/lib/data/fixtures.ts's 80-row demo set doesn't include at all. One minimal,
 * hand-authored, contract-valid row per model (frontend/BACKEND_API.md §4) fills the gap so every
 * one of the 18 models is actually exercised, not just the 12 the demo dataset happens to cover.
 */
const EXTRA_ROWS: { model: ModelName; data: Record<string, unknown> & { id: string } }[] = [
  {
    model: "ProjectUpdate",
    data: {
      id: "test-pu-1",
      projectId: "proj-driver-app",
      authorId: "u-yk",
      health: "onTrack",
      body: "Shipped the login screen.",
      createdAt: "2026-08-25T00:00:00.000Z",
      updatedAt: "2026-08-25T00:00:00.000Z",
    },
  },
  {
    model: "Comment",
    data: {
      id: "test-comment-1",
      issueId: "issue-tre-37",
      authorId: "u-yk",
      body: "Moving this to Done — pipeline mock-up is live.",
      createdAt: "2026-08-25T09:14:02.311Z",
      updatedAt: "2026-08-25T09:14:02.311Z",
    },
  },
  {
    model: "Favorite",
    data: {
      id: "test-fav-1",
      userId: "u-yk",
      entityType: "issue",
      entityId: "issue-tre-37",
      sortOrder: 100,
    },
  },
  {
    model: "ViewPreference",
    data: {
      id: "u-yk:team/TRENDZO/all",
      userId: "u-yk",
      viewKey: "team/TRENDZO/all",
      layout: "list",
      grouping: "status",
      subGrouping: "none",
      ordering: "manual",
      showSubIssues: true,
      showEmptyGroups: true,
      completedFilter: "all",
      displayProperties: ["priority", "assignee"],
    },
  },
  {
    model: "Invite",
    data: {
      id: "test-invite-1",
      email: "new-hire@synquic.in",
      role: "member",
      invitedById: "u-yk",
      status: "pending",
      createdAt: "2026-08-25T00:00:00.000Z",
    },
  },
  {
    model: "Initiative",
    data: {
      id: "test-init-1",
      slug: "q4-platform-2f9c",
      name: "Q4 Platform",
      status: "active",
      projectIds: ["proj-driver-app"],
      sortOrder: 100,
      createdAt: "2026-08-25T00:00:00.000Z",
      updatedAt: "2026-08-25T00:00:00.000Z",
    },
  },
];

describe("schema round-trip (all 18 sync-wire models)", () => {
  beforeAll(async () => {
    await connectDb();
  });

  afterAll(async () => {
    await Promise.all(
      Object.values(MODEL_MAP).map((model) => model.deleteMany({ workspaceId: TEST_WORKSPACE_ID })),
    );
    await disconnectDb();
  });

  const fixtureRows = buildFixtures().map((row) =>
    // Workspace.slug is a genuine GLOBAL unique constraint (Phase 7 — it's the `/<slug>/...`
    // route segment, unlike every other model's `id`, which is only unique *within* a
    // workspace). The real fixture's slug ("synquic-labs") already belongs to the actual seeded
    // dev workspace, so inserting it again here — even under this test's disposable workspaceId
    // — would collide for real. Substitute a disposable slug for this one row only; everything
    // else about the fixture is untouched.
    row.model === "Workspace"
      ? { ...row, data: { ...row.data, slug: `${TEST_WORKSPACE_ID}-slug` } }
      : row,
  );
  const allRows = [...fixtureRows, ...EXTRA_ROWS];

  it("covers all 18 models", () => {
    const covered = new Set(allRows.map((r) => r.model));
    const expected: ModelName[] = [
      "Workspace",
      "User",
      "Team",
      "WorkflowState",
      "Issue",
      "Label",
      "Project",
      "ProjectUpdate",
      "Milestone",
      "Comment",
      "Activity",
      "Notification",
      "Favorite",
      "ViewPreference",
      "UserSettings",
      "Invite",
      "Initiative",
      "Cycle",
    ];
    for (const model of expected) {
      expect(covered.has(model)).toBe(true);
    }
  });

  it.each(allRows.map((r) => [`${r.model}:${r.data.id}`, r] as const))(
    "round-trips %s with byte-identical shape (minus workspaceId)",
    async (_label, { model, data }) => {
      const Model = MODEL_MAP[model];
      await Model.create(toDocument(data, TEST_WORKSPACE_ID));

      const stored = await Model.findOne({ id: data.id, workspaceId: TEST_WORKSPACE_ID }).lean();
      expect(stored).not.toBeNull();

      const roundTripped = fromDocument(stored as Record<string, unknown>);
      expect(roundTripped).toEqual(data);
    },
  );
});
