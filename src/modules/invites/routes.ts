import { Router } from "express";
import { createRateLimiter } from "../../core/middleware/rateLimit";
import { postAcceptInvite } from "./controller";

/** Mounted at `/invites` in app.ts. Public — see the comment in controller.ts. */
export const invitesRouter = Router();

const acceptRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 20 });

invitesRouter.post("/:token/accept", acceptRateLimit, postAcceptInvite);
