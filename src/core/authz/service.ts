import { UserModel } from "../../modules/users";
import { AttributeModel } from "./attributeModel";
import { ATTRIBUTE_CATALOGUE, SYSTEM_ROLE_ATTRIBUTES, type SystemRoleName } from "./catalogue";
import { RoleAssignmentModel } from "./roleAssignmentModel";
import { RoleModel } from "./roleModel";

/** Idempotent — upserts each catalogue attribute by its unique `key`. Safe to call on every request. */
export async function seedAttributeCatalogue(): Promise<void> {
  await Promise.all(
    ATTRIBUTE_CATALOGUE.map((attr) =>
      AttributeModel.updateOne(
        { key: attr.key },
        { $setOnInsert: { ...attr, system: true } },
        { upsert: true },
      ),
    ),
  );
}

/**
 * Creates the three system roles for a workspace if they don't exist yet, seeded with the default
 * attribute sets from catalogue.ts. Uses `$setOnInsert` deliberately — an existing role is never
 * touched, so an admin's later customization (Phase 11) is never silently reset by this running
 * again (it's called defensively from `assignSystemRole` on every signup/login).
 */
export async function ensureSystemRolesForWorkspace(workspaceId: string): Promise<void> {
  await seedAttributeCatalogue();

  const attributes = await AttributeModel.find({
    key: { $in: ATTRIBUTE_CATALOGUE.map((a) => a.key) },
  }).lean();
  const idByKey = new Map(attributes.map((a) => [a.key, a._id]));

  await Promise.all(
    (Object.keys(SYSTEM_ROLE_ATTRIBUTES) as SystemRoleName[]).map((roleName) => {
      const attributeIds = SYSTEM_ROLE_ATTRIBUTES[roleName]
        .map((key) => idByKey.get(key))
        .filter((id) => id !== undefined);
      return RoleModel.updateOne(
        { workspaceId, name: roleName, isSystem: true },
        { $setOnInsert: { attributeIds, description: `System ${roleName} role` } },
        { upsert: true },
      );
    }),
  );
}

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 5, task 6: assigns one of the three system roles to a user and
 * mirrors the choice onto the legacy `UserData.role` display field in the same call, so the two
 * never drift. A user holds at most one system role at a time (mirroring the single-value legacy
 * field) — any custom role assignments (Phase 11) are left untouched.
 */
export async function assignSystemRole(
  userId: string,
  workspaceId: string,
  roleName: SystemRoleName,
): Promise<void> {
  await ensureSystemRolesForWorkspace(workspaceId);

  const systemRoles = await RoleModel.find({ workspaceId, isSystem: true }).lean();
  const target = systemRoles.find((r) => r.name === roleName);
  if (!target) {
    throw new Error(`System role "${roleName}" not found for workspace ${workspaceId}`);
  }

  const systemRoleIds = systemRoles.map((r) => r._id);
  await RoleAssignmentModel.deleteMany({ userId, workspaceId, roleId: { $in: systemRoleIds } });
  await RoleAssignmentModel.create({ userId, roleId: target._id, workspaceId });

  await UserModel.updateOne({ id: userId, workspaceId }, { $set: { role: roleName } });
}
