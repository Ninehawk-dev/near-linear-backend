import { env } from "../../config/env";
import type { HookContext } from "../../core/sync-engine/registry";
import { UserModel } from "../users";
import { sendInviteEmail } from "./mailer";
import { generateInviteToken, hashInviteToken, INVITE_TOKEN_TTL_MS } from "./token";
import { InviteTokenModel } from "./tokenModel";

/**
 * docs/IMPLEMENTATION_PLAN.md Phase 11, task 1's "sends an email with an acceptance link/token" —
 * the one genuinely new side effect an Invite create needs. Everything else about invite
 * creation/listing/revocation already works today through the generic sync engine
 * (frontend/src/components/members/InvitePeopleDialog.tsx writes the row directly; MembersView.tsx
 * reads/deletes it the same way) — no new REST route for any of that.
 */
export async function inviteAfterApply(ctx: HookContext): Promise<void> {
  if (ctx.kind !== "create") return;

  const email = ctx.data.email;
  if (typeof email !== "string") return; // schema already guarantees this; defensive only

  const rawToken = generateInviteToken();
  await InviteTokenModel.create({
    inviteId: ctx.modelId,
    workspaceId: ctx.actor.workspaceId,
    tokenHash: hashInviteToken(rawToken),
    expiresAt: new Date(Date.now() + INVITE_TOKEN_TTL_MS),
  });

  const inviter = await UserModel.findOne({
    workspaceId: ctx.actor.workspaceId,
    id: ctx.actor.userId,
  }).lean<{ displayName: string } | null>();

  const acceptUrl = `${env.APP_ORIGIN}/invites/${rawToken}/accept`;
  await sendInviteEmail(email, acceptUrl, inviter?.displayName ?? "A workspace admin");
}
