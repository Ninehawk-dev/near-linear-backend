import { AttributeAssignmentModel } from "./attributeAssignmentModel";
import { RoleAssignmentModel } from "./roleAssignmentModel";
import { RoleModel } from "./roleModel";

export interface EffectiveAttribute {
  key: string;
  /** Present only for a scoped grant — absent means "applies everywhere in this workspace." */
  scopeTeamId?: string;
  scopeProjectId?: string;
}

export interface CanContext {
  teamId?: string;
  projectId?: string;
  /** The resource being acted on, for condition functions (e.g. checking `resource.creatorId`). */
  resource?: Record<string, unknown>;
}

/**
 * Per-attribute ABAC refinement beyond simple possession (docs/IMPLEMENTATION_PLAN.md §4.2) —
 * e.g. `issue:delete:own` also requires the actor to be the resource's creator. Registered in
 * code, next to the attribute's definition — never admin-editable rules.
 */
type ConditionFn = (actorUserId: string, context: CanContext) => boolean;

const CONDITIONS: Partial<Record<string, ConditionFn>> = {
  "issue:delete:own": (actorUserId, context) => context.resource?.creatorId === actorUserId,
};

/**
 * Live resolution (§4.2) — always reads roles/assignments fresh from the DB, never a cached or
 * token-embedded snapshot, so editing a role's attributes or revoking a grant takes effect on the
 * very next call, no re-login required.
 */
export async function getEffectiveAttributes(
  userId: string,
  workspaceId: string,
): Promise<EffectiveAttribute[]> {
  const [roleAssignments, attributeAssignments] = await Promise.all([
    RoleAssignmentModel.find({ userId, workspaceId }).lean(),
    AttributeAssignmentModel.find({ userId, workspaceId })
      .populate<{ attributeId: { key: string } }>("attributeId", "key")
      .lean(),
  ]);

  const roleIds = roleAssignments.map((ra) => ra.roleId);
  const roles = roleIds.length
    ? await RoleModel.find({ _id: { $in: roleIds } })
        .populate<{ attributeIds: { key: string }[] }>("attributeIds", "key")
        .lean()
    : [];
  const roleById = new Map(roles.map((r) => [String(r._id), r]));

  const fromRoles: EffectiveAttribute[] = roleAssignments.flatMap((ra) => {
    const role = roleById.get(String(ra.roleId));
    if (!role) return [];
    return role.attributeIds.map((attr) => ({
      key: attr.key,
      scopeTeamId: ra.scopeTeamId ?? undefined,
      scopeProjectId: ra.scopeProjectId ?? undefined,
    }));
  });

  const fromDirect: EffectiveAttribute[] = attributeAssignments
    .filter((aa) => aa.attributeId != null)
    .map((aa) => ({
      key: aa.attributeId.key,
      scopeTeamId: aa.scopeTeamId ?? undefined,
      scopeProjectId: aa.scopeProjectId ?? undefined,
    }));

  return [...fromRoles, ...fromDirect];
}

/** A grant with no scope on a field applies regardless of context; a scoped grant must match exactly. */
function grantApplies(grant: EffectiveAttribute, context: CanContext): boolean {
  if (grant.scopeTeamId !== undefined && grant.scopeTeamId !== context.teamId) return false;
  if (grant.scopeProjectId !== undefined && grant.scopeProjectId !== context.projectId) return false;
  return true;
}

/**
 * Default deny (§4.2): no matching, in-scope grant anywhere in `effectiveAttributes` means denied,
 * full stop. A matching grant then still has to clear that attribute's condition function, if any.
 */
export function can(
  actorUserId: string,
  effectiveAttributes: EffectiveAttribute[],
  attributeKey: string,
  context: CanContext = {},
): boolean {
  const hasApplicableGrant = effectiveAttributes.some(
    (grant) => grant.key === attributeKey && grantApplies(grant, context),
  );
  if (!hasApplicableGrant) return false;

  const condition = CONDITIONS[attributeKey];
  return condition ? condition(actorUserId, context) : true;
}
