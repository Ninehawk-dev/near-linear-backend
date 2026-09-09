import { connectDb, disconnectDb } from "../config/db";
import { assignSystemRole, type SystemRoleName } from "../core/authz";
import { logger } from "../core/logger";
import { buildFixtures, DEMO_WORKSPACE } from "./fixtures";
import { MODEL_MAP, toDocument } from "./modelMap";

/**
 * Populates a workspace with the 80-row demo dataset (docs/IMPLEMENTATION_PLAN.md Phase 1) — the
 * same content frontend/BACKEND_API.md's worked examples show. Safe to re-run: clears this
 * workspace's rows from every model's collection first, so it never hits a duplicate-key error.
 *
 * Usage: npm run seed
 */
async function main(): Promise<void> {
  await connectDb();

  const workspaceId = DEMO_WORKSPACE.id;
  const rows = buildFixtures();

  logger.info({ workspaceId, rowCount: rows.length }, "Clearing existing seed rows");
  await Promise.all(
    Object.values(MODEL_MAP).map((model) => model.deleteMany({ workspaceId })),
  );

  logger.info({ workspaceId, rowCount: rows.length }, "Inserting fixture rows");
  for (const { model, data } of rows) {
    const Model = MODEL_MAP[model];
    await Model.create(toDocument(data, workspaceId));
  }

  // Phase 5: give the demo users real role_assignments matching their fixture `role` field —
  // these predate RBAC/ABAC, so without this GET /auth/me's `permissions` would be empty for them.
  const userRows = rows.filter((r) => r.model === "User");
  for (const { data } of userRows) {
    const roleName = (data.role as SystemRoleName | undefined) ?? "member";
    await assignSystemRole(data.id, workspaceId, roleName);
  }
  logger.info({ workspaceId, userCount: userRows.length }, "Assigned system roles to demo users");

  logger.info(
    { workspaceId, slug: DEMO_WORKSPACE.slug, rowCount: rows.length },
    "Seed complete — point NEXT_PUBLIC_API_BASE_URL at this backend and open " +
      `/${DEMO_WORKSPACE.slug}/team/TRENDZO/all once Phase 6's bootstrap route exists`,
  );

  await disconnectDb();
}

main().catch((err) => {
  logger.error({ err }, "Seed failed");
  process.exit(1);
});
