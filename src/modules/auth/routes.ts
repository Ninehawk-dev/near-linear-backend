import { Router } from "express";
import { createRateLimiter } from "../../core/middleware/rateLimit";
import {
  deleteSession,
  getMe,
  getSaml,
  getSessions,
  postLogin,
  postLogout,
  postLogoutAll,
  postPasskeyChallenge,
  postPasskeyVerify,
  postRefresh,
  postSignup,
} from "./controller";
import { requireAuth } from "./middleware";

export const authRouter = Router();

// Phase 14, task 1: a blanket floor across every /auth/* route (refresh, logout, sessions, me —
// anything without its own tighter limit) so none of them is ever fully unbounded. 200/15min per
// IP comfortably covers legitimate traffic (AuthContext's silent-renew timer refreshes roughly
// every 12 minutes per session, plus occasional 401-triggered retries) even for many concurrent
// users behind a shared IP (NAT/corporate network), while still bounding abuse.
authRouter.use(createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 200 }));

// Brute-force protection: generous enough for a real user mistyping a password a few times,
// tight enough to make credential-stuffing impractical.
const credentialRateLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, limit: 20 });

authRouter.post("/signup", credentialRateLimit, postSignup);
authRouter.post("/login", credentialRateLimit, postLogin);

authRouter.post("/refresh", postRefresh);
authRouter.post("/logout", postLogout);

authRouter.post("/logout-all", requireAuth, postLogoutAll);
authRouter.get("/sessions", requireAuth, getSessions);
authRouter.delete("/sessions/:id", requireAuth, deleteSession);
authRouter.get("/me", requireAuth, getMe);

// Stubbed per docs/IMPLEMENTATION_PLAN.md Phase 3b — no WebAuthn/SAML in v1, and no Google/OAuth
// route at all (dropped, not deferred, per explicit user direction).
authRouter.post("/passkey/challenge", postPasskeyChallenge);
authRouter.post("/passkey/verify", postPasskeyVerify);
authRouter.get("/saml", getSaml);
