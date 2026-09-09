import { isProduction } from "../../config/env";
import { logger } from "../../core/logger";

/**
 * frontend/BACKEND_API.md §4.16: "Delivering the mail is the only server-side part." No SMTP
 * provider/credentials exist in this project (env.ts has none, and none were supplied) — same
 * situation as Phase 3b's dropped Google OAuth, minus a decision to make, since there's no
 * alternative delivery path to fall back to. Swapping in a real provider later is a one-file
 * change (replace the body of this function, keep the signature) — nothing else in the invite
 * flow needs to change.
 *
 * Phase 14, task 5 (logging shouldn't leak secrets): `acceptUrl` embeds the raw, unhashed
 * acceptance token — the same secret `InviteTokenModel` only ever stores a hash of. Logging it in
 * full is fine in dev/test (there's no other way to exercise the accept flow without a real
 * mailbox, and it's the whole point of this stand-in), but doing the same in a real deployment
 * would leave every pending invite's accept link sitting in plaintext in server logs, readable by
 * anyone with log access. In production this logs that an email *would* be sent, without the link.
 */
export async function sendInviteEmail(
  email: string,
  acceptUrl: string,
  invitedByName: string,
  // Parameterized (rather than reading the module-level `isProduction` const directly) purely so
  // the production branch — the security-relevant one — is unit-testable without needing to fake
  // NODE_ENV=production for a whole test file; real callers never pass this.
  prod: boolean = isProduction,
): Promise<void> {
  if (prod) {
    logger.warn(
      { email, invitedByName },
      "Invite email not sent — no SMTP provider configured (modules/invites/mailer.ts). " +
        "The invite is unusable until real email delivery is wired in.",
    );
    return;
  }
  logger.info({ email, acceptUrl, invitedByName }, "Invite email (SMTP not configured — logging instead)");
}
