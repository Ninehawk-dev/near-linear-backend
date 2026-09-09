import { createHmac, timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { env } from "../../config/env";

/** Rejection window for a signed request that carries X-Timestamp (frontend/BACKEND_API.md §7.3). */
const REPLAY_WINDOW_SECONDS = 300;

function hexEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  // timingSafeEqual throws on a length mismatch; check that first — the length of a signature is
  // not a secret.
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

/**
 * Verify `X-Signature` against the raw body (docs/IMPLEMENTATION_PLAN.md Phase 12, task 2; ported
 * verbatim from frontend/src/app/api/integrations/inbound/route.ts). Returns an error message when
 * the request must be rejected, or `undefined` when it is authentic (or when
 * `INTEGRATIONS_SIGNING_SECRET` isn't configured, which leaves the route open for development —
 * never silently treated the same as "verified" by the caller, which must still log/flag this).
 */
export function signatureFailure(req: Request, rawBody: string): string | undefined {
  const secret = env.INTEGRATIONS_SIGNING_SECRET;
  if (secret === undefined || secret === "") return undefined;

  const header = req.get("x-signature");
  if (header === undefined || header.trim() === "") {
    return "Missing X-Signature header";
  }
  const match = /^sha256=([0-9a-f]+)$/i.exec(header.trim());
  if (match === null) {
    return "Malformed X-Signature header - expected sha256=<hex>";
  }

  const timestampHeader = req.get("x-timestamp");
  let signedPayload = rawBody;
  if (timestampHeader !== undefined && timestampHeader.trim() !== "") {
    const timestamp = Number.parseInt(timestampHeader.trim(), 10);
    if (!Number.isFinite(timestamp)) {
      return "Malformed X-Timestamp header - expected unix seconds";
    }
    const skew = Math.abs(Math.floor(Date.now() / 1000) - timestamp);
    if (skew > REPLAY_WINDOW_SECONDS) {
      return `Stale request - X-Timestamp is ${skew}s off (window is ${REPLAY_WINDOW_SECONDS}s)`;
    }
    signedPayload = `${timestamp}.${rawBody}`;
  }

  const expected = createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
  return hexEqual(match[1]!.toLowerCase(), expected) ? undefined : "Signature verification failed";
}
